import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import fs from "fs";
import readline from "readline";
import pg from "pg";

const apiId = Number(process.env.TG_API_ID);
const apiHash = process.env.TG_API_HASH;
const sessionFile = "/data/session.txt";
const saved = fs.existsSync(sessionFile) ? fs.readFileSync(sessionFile, "utf8").trim() : "";
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((res) => rl.question(q, res));
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const client = new TelegramClient(new StringSession(saved), apiId, apiHash, { connectionRetries: 5 });
await client.start({
  phoneNumber: async () => await ask("Vault phone (+998...): "),
  phoneCode: async () => await ask("Code from Telegram: "),
  password: async () => await ask("2FA password (if any): "),
  onError: (e) => console.log("LOGIN_ERROR", e.message),
});
rl.close();
fs.mkdirSync("/data", { recursive: true });
fs.writeFileSync(sessionFile, client.session.save());
const me = await client.getMe();
console.log("VAULT_LOGGED_IN", me.firstName, "@" + me.username, "id=" + me.id);

const slugify = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

async function ensureCatalogGift(g) {
  if (g.className === "StarGiftUnique") {
    const slug = slugify(g.slug);
    let imageUrl = null;
    try {
      const model = g.attributes.find(a => a.className === "StarGiftAttributeModel");
      const buf = await client.downloadMedia(model.document, { thumb: "m" });
      if (buf) { fs.writeFileSync("/gifts-img/" + slug + ".jpg", buf); imageUrl = "/gifts/" + slug + ".jpg"; }
    } catch (e) { console.log("UNIQUE_IMG_ERR", slug, e.message); }
    const cat = await db.query(
      "select floor_price_nano from gifts where name=$1 and tg_gift_id is not null limit 1", [g.title]);
    const floor = cat.rows[0]?.floor_price_nano || 0;
    const r = await db.query(
      `insert into gifts (slug, name, is_unique, image_url, floor_price_nano) values ($1,$2,true,$3,$4)
       on conflict (slug) do update set name=excluded.name, image_url=coalesce(excluded.image_url, gifts.image_url)
       returning id, floor_price_nano`,
      [slug, g.title + " #" + g.num, imageUrl, floor]);
    return r.rows[0];
  }
  const stars = Number(g.stars || 0);
  const floorNano = BigInt(Math.round(stars * 2e7));
  const r = await db.query(
    `insert into gifts (slug, name, tg_gift_id, stars_price, floor_price_nano, image_url)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (tg_gift_id) do update set stars_price=excluded.stars_price
     returning id, floor_price_nano`,
    ["tg-" + g.id.toString(), "Gift " + stars + " Stars", g.id.toString(), stars, floorNano.toString(),
     "/gifts/" + g.id.toString() + ".jpg"]);
  return r.rows[0];
}

async function credit(vaultGiftId, fromTgId, giftRow) {
  if (!fromTgId) return;
  const u = await db.query("select id from users where telegram_id=$1", [fromTgId]);
  if (!u.rows[0]) { console.log("DEPOSIT_UNKNOWN_USER", fromTgId); return; }
  const inv = await db.query(
    `insert into inventory (user_id, gift_id, source, source_ref, acquired_price_nano)
     values ($1,$2,'deposit',$3,$4) returning id`,
    [u.rows[0].id, giftRow.id, String(vaultGiftId), giftRow.floor_price_nano]);
  await db.query("update vault_gifts set user_id=$1, inventory_id=$2, status='credited' where id=$3",
    [u.rows[0].id, inv.rows[0].id, vaultGiftId]);
  console.log("DEPOSIT_CREDITED user=" + u.rows[0].id + " gift=" + giftRow.id + " inv=" + inv.rows[0].id);
}

async function scanDeposits() {
  try {
    const res = await client.invoke(new Api.payments.GetSavedStarGifts({
      peer: new Api.InputPeerSelf(), offset: "", limit: 100,
    }));
    for (const sg of res.gifts || []) {
      const g = sg.gift;
      const isUnique = g.className === "StarGiftUnique";
      const savedId = sg.savedId ? sg.savedId.toString() : null;
      const uniqueSlug = isUnique ? g.slug : null;
      if (!savedId && !uniqueSlug) continue;
      const fromTgId = sg.fromId?.userId ? sg.fromId.userId.toString() : null;
      const ins = await db.query(
        `insert into vault_gifts (saved_id, msg_id, tg_gift_id, unique_slug, title, num, from_tg_id, raw)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict do nothing returning id`,
        [savedId, sg.msgId || null, (isUnique ? g.giftId : g.id)?.toString() || null,
         uniqueSlug, isUnique ? g.title : null, isUnique ? g.num : null, fromTgId,
         JSON.stringify({ transferStars: sg.transferStars?.toString(), canTransferAt: sg.canTransferAt })]);
      if (!ins.rows[0]) continue;
      console.log("DEPOSIT_NEW", uniqueSlug || savedId, "from", fromTgId);
      const giftRow = await ensureCatalogGift(g);
      await credit(ins.rows[0].id, fromTgId, giftRow);
    }
  } catch (e) { console.log("SCAN_ERROR", e.message); }
}

async function processWithdraws() {
  const jobs = await db.query(
    `select w.*, v.saved_id, u.username from withdraw_jobs w
     left join vault_gifts v on v.id=w.vault_gift_id
     join users u on u.id=w.user_id
     where w.status='pending' order by w.id limit 5`);
  for (const job of jobs.rows) {
    try {
      if (!job.saved_id) throw new Error("no saved_id on vault gift");
      const toId = await client.getInputEntity(job.username ? "@" + job.username : job.to_tg_id.toString());
      await client.invoke(new Api.payments.TransferStarGift({
        stargift: new Api.InputSavedStarGiftUser({ peer: new Api.InputPeerSelf(), savedId: BigInt(job.saved_id) }),
        toId,
      }));
      await db.query("update withdraw_jobs set status='done', done_at=now() where id=$1", [job.id]);
      await db.query("update inventory set status='withdrawn' where id=$1", [job.inventory_id]);
      await db.query("update vault_gifts set status='withdrawn' where id=$1", [job.vault_gift_id]);
      console.log("WITHDRAW_DONE job=" + job.id);
    } catch (e) {
      await db.query("update withdraw_jobs set status='failed', error=$1 where id=$2", [e.message, job.id]);
      await db.query("update inventory set status='owned' where id=$1 and status='withdrawing'", [job.inventory_id]);
      console.log("WITHDRAW_FAILED job=" + job.id, e.message);
    }
  }
}

async function syncNames() {
  try {
    const names = await (await fetch("https://api.changes.tg/gifts",{signal:AbortSignal.timeout(10000)})).json();
    let n = 0;
    for (const name of names) {
      try {
        const d = await (await fetch("https://api.changes.tg/gift/" + encodeURIComponent(name),{signal:AbortSignal.timeout(5000)})).json();
        if (d.gift?.id) {
          const r = await db.query(
            "update gifts set name=$1 where tg_gift_id=$2 and name like '%Gift % Stars'",
            [d.gift.name, d.gift.id]);
          n += r.rowCount;
        }
      } catch (e) { /* tek isim hatasi gec */ }
    }
    console.log("NAMES_SYNCED", n);
    const ci = await db.query(`
      insert into case_items (case_id,gift_id,weight)
      select c.id,g.id,greatest(1,10000/g.stars_price) from cases c join gifts g
       on g.tg_gift_id is not null and g.name not like '%Gift % Stars'
       and ((c.slug='gift-box' and g.stars_price between 15 and 50)
         or (c.slug='premium-box' and g.stars_price between 100 and 500)
         or (c.slug='whale-box' and g.stars_price between 500 and 2500))
      on conflict do nothing`);
    console.log("CASE_ITEMS_SEEDED", ci.rowCount);
    const ga = await db.query(`update gifts set is_active=true
      where id in (select gift_id from case_items)
        and tg_gift_id is not null and name not like '%Gift % Stars'`);
    console.log("GIFTS_ACTIVATED", ga.rowCount);
    const rr = await db.query(`update gifts set rarity=case
      when stars_price<=50 then 'common' when stars_price<=150 then 'rare'
      when stars_price<=500 then 'epic' when stars_price<=2500 then 'legendary'
      else 'mythic' end
      where tg_gift_id is not null and stars_price is not null`);
    console.log("RARITY_SYNCED", rr.rowCount);
  } catch (e) { console.log("NAMES_ERROR", e.message); }
}
async function syncCatalog() {
  try {
    const cat = await client.invoke(new Api.payments.GetStarGifts({ hash: 0 }));
    let n = 0;
    for (const g of cat.gifts || []) {
      const stars = Number(g.stars || 0);
      const emoji = g.sticker?.attributes?.map(a => a.alt).filter(Boolean)[0] || "🎁";
      const name = emoji + " Gift " + stars + " Stars";
      const floorNano = BigInt(Math.round(stars * 2e7)).toString();
      const imgPath = "/gifts-img/" + g.id.toString() + ".jpg";
      if (!fs.existsSync(imgPath)) {
        try {
          const buf = await client.downloadMedia(g.sticker, { thumb: "m" });
          if (buf) fs.writeFileSync(imgPath, buf);
        } catch (e) { /* thumb yoksa gec */ }
      }
      await db.query(
        `insert into gifts (slug, name, tg_gift_id, stars_price, floor_price_nano, image_url, is_active)
         values ($1,$2,$3,$4,$5,$6,false)
         on conflict (tg_gift_id) do update set stars_price=excluded.stars_price,
           image_url=excluded.image_url,
           name=case when gifts.name like '%Gift % Stars' then excluded.name else gifts.name end`,
        ["tg-" + g.id.toString(), name, g.id.toString(), stars, floorNano, "/gifts/" + g.id.toString() + ".jpg"]);
      n++;
    }
    console.log("CATALOG_SYNCED", n);
  } catch (e) { console.log("CATALOG_ERROR", e.message); }
}
for (const [slug, dbSlug] of [["BDayCandle-1","bday-candle"],["EternalCandle-1","eternal-candle"],["SnakeBox-1","snake-box"],["HomemadeCake-1","homemade-cake"],["PreciousPeach-1","precious-peach"],["DurovsCap-1","durovs-cap"],["PlushPepe-1","plush-pepe"]]) {
  try {
    const r = await client.invoke(new Api.payments.GetUniqueStarGift({ slug }));
    const model = r.gift.attributes.find(a => a.className === "StarGiftAttributeModel");
    const buf = await client.downloadMedia(model.document, { thumb: "m" });
    if (buf) {
      fs.writeFileSync("/gifts-img/" + dbSlug + ".jpg", buf);
      await db.query("update gifts set image_url=$1 where slug=$2", ["/gifts/" + dbSlug + ".jpg", dbSlug]);
      console.log("SEED_IMG_OK", dbSlug);
    }
  } catch(e){ console.log("SEED_IMG_ERR", dbSlug, e.message); }
}
setInterval(scanDeposits, 30000);
setInterval(processWithdraws, 15000);
scanDeposits().catch(e=>console.log("SCAN_ERROR",e.message));
const syncAll=()=>syncCatalog().then(()=>syncNames()).catch(e=>console.log("SYNC_ERROR",e.message));
syncAll();
setInterval(syncAll, 6 * 3600 * 1000);
console.log("Vault ready. Scanning deposits every 30s.");
