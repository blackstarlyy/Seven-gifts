import Fastify from "fastify";
import cors from "@fastify/cors";
import pg from "pg";
import { Redis } from "ioredis";
import crypto from "node:crypto";

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const redis = new Redis(process.env.REDIS_URL ?? "redis://redis:6379");
const BOT_TOKEN = process.env.BOT_TOKEN ?? "";
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret";

app.get("/health", async () => ({ ok: true, service: "seven-api", ts: Date.now() }));

app.get("/health/deep", async (_req, reply) => {
  try {
    await pool.query("SELECT 1");
    const pong = await redis.ping();
    return { ok: true, db: "up", redis: pong };
  } catch (e) {
    return reply.code(503).send({ ok: false, error: String(e) });
  }
});

function validateInitData(initData: string) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const pairs: string[] = [];
  params.forEach((v, k) => pairs.push(`${k}=${v}`));
  pairs.sort();
  const secret = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const computed = crypto.createHmac("sha256", secret).update(pairs.join("\n")).digest("hex");
  if (computed !== hash) return null;
  const authDate = Number(params.get("auth_date") ?? 0);
  if (Date.now() / 1000 - authDate > 86400) return null;
  const userRaw = params.get("user");
  if (!userRaw) return null;
  return { user: JSON.parse(userRaw), startParam: params.get("start_param") };
}

function signJwt(payload: object) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token: string) {
  const [header, body, sig] = token.split(".");
  if (!header || !body || !sig) return null;
  const expected = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  if (expected !== sig) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString());
  if (payload.exp < Date.now() / 1000) return null;
  return payload;
}

app.post("/auth/telegram", async (req, reply) => {
  const { initData } = (req.body ?? {}) as { initData?: string };
  if (!initData) return reply.code(400).send({ error: { code: "NO_INIT_DATA" } });
  const data = validateInitData(initData);
  if (!data) return reply.code(401).send({ error: { code: "INVALID_INIT_DATA" } });
  const u = data.user;
  const refCode = "SG" + u.id.toString(36).toUpperCase();
  let referrerId: number | null = null;
  if (data.startParam) {
    const r = await pool.query("SELECT id FROM users WHERE ref_code=$1", [data.startParam]);
    if (r.rows[0]) referrerId = r.rows[0].id;
  }
  const res = await pool.query(
    `INSERT INTO users (telegram_id, username, first_name, last_name, avatar_url, language, ref_code, referrer_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (telegram_id) DO UPDATE SET username=EXCLUDED.username,
       first_name=EXCLUDED.first_name, avatar_url=EXCLUDED.avatar_url, last_seen_at=now()
     RETURNING id, telegram_id, username, first_name, avatar_url, level, vip_tier, ref_code, is_banned`,
    [u.id, u.username ?? null, u.first_name ?? null, u.last_name ?? null, u.photo_url ?? null, u.language_code ?? "en", refCode, referrerId]
  );
  const user = res.rows[0];
  if (user.is_banned) return reply.code(403).send({ error: { code: "BANNED" } });
  for (const cur of ["GRAM", "STARS", "BONUS"]) {
    await pool.query(
      "INSERT INTO wallets (user_id, currency) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [user.id, cur]
    );
  }
  const token = signJwt({ sub: user.id, tg: user.telegram_id, exp: Math.floor(Date.now() / 1000) + 86400 });
  const wallets = await pool.query("SELECT currency, balance_nano FROM wallets WHERE user_id=$1", [user.id]);
  return { token, user, wallets: wallets.rows };
});

app.get("/me", async (req, reply) => {
  const auth = req.headers.authorization ?? "";
  const payload = verifyJwt(auth.replace("Bearer ", ""));
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const res = await pool.query(
    "SELECT id, telegram_id, username, first_name, avatar_url, level, xp, vip_tier, ref_code FROM users WHERE id=$1",
    [payload.sub]
  );
  const wallets = await pool.query("SELECT currency, balance_nano, locked_nano FROM wallets WHERE user_id=$1", [payload.sub]);
  return { user: res.rows[0], wallets: wallets.rows };
});


function requireUser(req: any) {
  const auth = req.headers.authorization ?? "";
  return verifyJwt(auth.replace("Bearer ", ""));
}

app.get("/cases", async () => {
  const res = await pool.query(
    `SELECT c.id,c.slug,c.name,c.price_nano,c.image_url,
       COALESCE(json_agg(json_build_object(
         'gift_id',g.id,'name',g.name,'slug',g.slug,'image_url',g.image_url,
         'floor_price_nano',g.floor_price_nano,'rarity',g.rarity,'weight',ci.weight
       ) ORDER BY ci.weight DESC) FILTER (WHERE g.id IS NOT NULL),'[]') AS items
     FROM cases c
     LEFT JOIN case_items ci ON ci.case_id=c.id
     LEFT JOIN gifts g ON g.id=ci.gift_id AND g.is_active
     WHERE c.is_active GROUP BY c.id ORDER BY c.sort`
  );
  return { cases: res.rows };
});

app.get("/inventory", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const res = await pool.query(
    `SELECT i.id,i.status,i.source,i.created_at,(EXISTS (SELECT 1 FROM vault_gifts v WHERE v.inventory_id=i.id AND v.status='credited')) AS can_withdraw,g.name,g.slug,g.image_url,g.floor_price_nano,g.rarity
     FROM inventory i JOIN gifts g ON g.id=i.gift_id
     WHERE i.user_id=$1 AND i.status='owned' ORDER BY i.created_at DESC`,
    [payload.sub]
  );
  return { inventory: res.rows };
});

app.post("/cases/:slug/open", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const slug = (req.params as any).slug;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const caseRes = await client.query("SELECT * FROM cases WHERE slug=$1 AND is_active", [slug]);
    const box = caseRes.rows[0];
    if (!box) { await client.query("ROLLBACK"); return reply.code(404).send({ error: { code: "CASE_NOT_FOUND" } }); }
    const wal = await client.query(
      "SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM' FOR UPDATE",
      [payload.sub]
    );
    const balance = BigInt(wal.rows[0].balance_nano);
    const price = BigInt(box.price_nano);
    if (balance < price) { await client.query("ROLLBACK"); return reply.code(402).send({ error: { code: "INSUFFICIENT_BALANCE" } }); }
    const items = await client.query(
      `SELECT g.*,ci.weight FROM case_items ci JOIN gifts g ON g.id=ci.gift_id
       WHERE ci.case_id=$1 AND g.is_active`, [box.id]
    );
    const total = items.rows.reduce((s: number, r: any) => s + r.weight, 0);
    let roll = crypto.randomInt(total);
    let gift = items.rows[0];
    for (const r of items.rows) { if (roll < r.weight) { gift = r; break; } roll -= r.weight; }
    const seedHash = crypto.createHash("sha256").update(`${payload.sub}:${box.id}:${Date.now()}:${roll}`).digest("hex");
    await client.query(
      "UPDATE wallets SET balance_nano=balance_nano-$1, version=version+1 WHERE user_id=$2 AND currency='GRAM'",
      [price.toString(), payload.sub]
    );
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type) VALUES ($1,'GRAM',$2,'case_open','case')",
      [payload.sub, (-price).toString()]
    );
    const open = await client.query(
      "INSERT INTO case_opens (user_id,case_id,gift_id,price_nano,seed_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [payload.sub, box.id, gift.id, price.toString(), seedHash]
    );
    const inv = await client.query(
      "INSERT INTO inventory (user_id,gift_id,source,source_ref,acquired_price_nano) VALUES ($1,$2,'case',$3,$4) RETURNING id",
      [payload.sub, gift.id, String(open.rows[0].id), gift.floor_price_nano]
    );
    await client.query("COMMIT");
    return {
      open_id: open.rows[0].id, inventory_id: inv.rows[0].id,
      gift: { id: gift.id, name: gift.name, slug: gift.slug, image_url: gift.image_url, floor_price_nano: gift.floor_price_nano, rarity: gift.rarity },
      balance_nano: (balance - price).toString()
    };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally { client.release(); }
});


const STARS_PER_GRAM = 50;

app.post("/payments/stars/invoice", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const stars = Math.floor(Number((req.body as any)?.stars ?? 0));
  if (!stars || stars < 1 || stars > 100000) return reply.code(400).send({ error: { code: "BAD_AMOUNT" } });
  const nano = BigInt(Math.floor(stars * 1e9 / STARS_PER_GRAM));
  const pay = await pool.query(
    "INSERT INTO payments (user_id,method,amount_stars,amount_nano) VALUES ($1,'stars',$2,$3) RETURNING id",
    [payload.sub, stars, nano.toString()]
  );
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/createInvoiceLink`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Seven Gifts balance",
      description: `${stars} Stars = ${Number(nano)/1e9} GRAM`,
      payload: `pay:${pay.rows[0].id}`,
      currency: "XTR",
      prices: [{ label: "Balance", amount: stars }]
    })
  });
  const data: any = await r.json();
  if (!data.ok) return reply.code(502).send({ error: { code: "INVOICE_FAILED", detail: data.description } });
  return { invoice_url: data.result, payment_id: pay.rows[0].id, gram: Number(nano)/1e9 };
});

app.post("/internal/stars/paid", async (req, reply) => {
  if (req.headers["x-internal-secret"] !== process.env.INTERNAL_SECRET)
    return reply.code(403).send({ error: { code: "FORBIDDEN" } });
  const { payload, charge_id, total_amount } = req.body as any;
  const paymentId = Number(String(payload ?? "").split(":")[1]);
  if (!paymentId || !charge_id) return reply.code(400).send({ error: { code: "BAD_PAYLOAD" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const res = await client.query("SELECT * FROM payments WHERE id=$1 FOR UPDATE", [paymentId]);
    const pay = res.rows[0];
    if (!pay) { await client.query("ROLLBACK"); return reply.code(404).send({ error: { code: "PAYMENT_NOT_FOUND" } }); }
    if (pay.status === "paid") { await client.query("COMMIT"); return { ok: true, already: true }; }
    if (pay.amount_stars !== total_amount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "AMOUNT_MISMATCH" } }); }
    await client.query(
      "UPDATE payments SET status='paid', provider_charge_id=$1, paid_at=now() WHERE id=$2",
      [charge_id, paymentId]
    );
    await client.query(
      "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM'",
      [pay.amount_nano, pay.user_id]
    );
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'stars_deposit','payment',$3)",
      [pay.user_id, pay.amount_nano, String(paymentId)]
    );
    await creditReferrer(client, pay.user_id, pay.amount_nano);
    await client.query("COMMIT");
    return { ok: true };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


const TON_ADDRESS = "UQDVmzwV5wdLhLsiaWJG0ouq01z5LzthQyXrTTEbcTUJ4yNZ";

app.get("/payments/ton/info", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const r = await pool.query("SELECT ref_code FROM users WHERE id=$1", [payload.sub]);
  return { address: TON_ADDRESS, memo: r.rows[0].ref_code, min_gram: 0.1 };
});

app.post("/internal/ton/paid", async (req, reply) => {
  if (req.headers["x-internal-secret"] !== process.env.INTERNAL_SECRET)
    return reply.code(403).send({ error: { code: "FORBIDDEN" } });
  const { memo, amount_nano, tx_id } = req.body as any;
  if (!memo || !amount_nano || !tx_id) return reply.code(400).send({ error: { code: "BAD_PAYLOAD" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const u = await client.query("SELECT id FROM users WHERE ref_code=$1", [memo]);
    if (!u.rows[0]) { await client.query("ROLLBACK"); return { ok: false, reason: "unknown_memo" }; }
    const userId = u.rows[0].id;
    const ins = await client.query(
      `INSERT INTO payments (user_id,method,amount_nano,status,provider_charge_id,paid_at)
       VALUES ($1,'ton',$2,'paid',$3,now()) ON CONFLICT (provider_charge_id) DO NOTHING RETURNING id`,
      [userId, String(amount_nano), String(tx_id)]
    );
    if (!ins.rows[0]) { await client.query("COMMIT"); return { ok: true, already: true }; }
    await client.query(
      "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM'",
      [String(amount_nano), userId]
    );
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'ton_deposit','payment',$3)",
      [userId, String(amount_nano), String(ins.rows[0].id)]
    );
    await creditReferrer(client, userId, amount_nano);
    await client.query("COMMIT");
    return { ok: true, user_id: userId };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


app.post("/inventory/:id/sell", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const invId = Number((req.params as any).id);
  if (!invId) return reply.code(400).send({ error: { code: "BAD_ID" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      `SELECT i.id, i.status, g.name, g.floor_price_nano
       FROM inventory i JOIN gifts g ON g.id=i.gift_id
       WHERE i.id=$1 AND i.user_id=$2 FOR UPDATE OF i`,
      [invId, payload.sub]
    );
    const item = r.rows[0];
    if (!item) { await client.query("ROLLBACK"); return reply.code(404).send({ error: { code: "ITEM_NOT_FOUND" } }); }
    if (item.status !== "owned") { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "NOT_OWNED" } }); }
    await client.query("UPDATE inventory SET status='sold' WHERE id=$1", [invId]);
    const w = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
      [item.floor_price_nano, payload.sub]
    );
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'gift_sale','inventory',$3)",
      [payload.sub, item.floor_price_nano, String(invId)]
    );
    await client.query("COMMIT");
    return { ok: true, gift: item.name, sold_nano: String(item.floor_price_nano), balance_nano: String(w.rows[0].balance_nano) };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


app.post("/inventory/:id/withdraw", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const invId = Number((req.params as any).id);
  if (!invId) return reply.code(400).send({ error: { code: "BAD_ID" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      `SELECT i.id, i.status, u.telegram_id FROM inventory i
       JOIN users u ON u.id=i.user_id
       WHERE i.id=$1 AND i.user_id=$2 FOR UPDATE OF i`,
      [invId, payload.sub]
    );
    const item = r.rows[0];
    if (!item) { await client.query("ROLLBACK"); return reply.code(404).send({ error: { code: "ITEM_NOT_FOUND" } }); }
    if (item.status !== "owned") { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "NOT_OWNED" } }); }
    const v = await client.query(
      "SELECT id FROM vault_gifts WHERE inventory_id=$1 AND status='credited' LIMIT 1", [invId]);
    if (!v.rows[0]) { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "NO_VAULT_GIFT" } }); }
    await client.query("UPDATE inventory SET status='withdrawing' WHERE id=$1", [invId]);
    const job = await client.query(
      `INSERT INTO withdraw_jobs (inventory_id, vault_gift_id, user_id, to_tg_id)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [invId, v.rows[0].id, payload.sub, item.telegram_id]);
    await client.query("COMMIT");
    return { ok: true, job_id: job.rows[0].id, status: "pending" };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});

async function creditReferrer(client: any, userId: number, amountNano: any) {
  const r = await client.query("SELECT referrer_id FROM users WHERE id=$1", [userId]);
  const refId = r.rows[0]?.referrer_id;
  if (!refId) return;
  const bonus = (BigInt(amountNano) * 10n) / 100n;
  if (bonus <= 0n) return;
  await client.query(
    "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM'",
    [bonus.toString(), refId]
  );
  await client.query(
    "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'referral_bonus','user',$3)",
    [refId, bonus.toString(), String(userId)]
  );
}

app.get("/referrals", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const me = await pool.query("SELECT ref_code FROM users WHERE id=$1", [payload.sub]);
  const friends = await pool.query(
    "SELECT first_name, username, level, created_at FROM users WHERE referrer_id=$1 ORDER BY created_at DESC LIMIT 50",
    [payload.sub]
  );
  const earned = await pool.query(
    "SELECT COALESCE(SUM(amount_nano),0) AS total FROM ledger WHERE user_id=$1 AND type='referral_bonus'",
    [payload.sub]
  );
  return {
    link: "https://t.me/SevenGifts_app?startapp=" + me.rows[0].ref_code,
    code: me.rows[0].ref_code,
    count: friends.rows.length,
    earned_nano: String(earned.rows[0].total),
    friends: friends.rows
  };
});


app.post("/games/dice", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const betGram = Number((req.body as any)?.bet ?? 0);
  const pick = String((req.body as any)?.pick ?? "");
  const betNano = BigInt(Math.round(betGram * 1e9));
  if (betNano < 10000000n || betNano > 100000000000n)
    return reply.code(400).send({ error: { code: "BAD_BET", min: 0.01, max: 100 } });
  const isExact = /^[1-6]$/.test(pick);
  if (!isExact && pick !== "low" && pick !== "high")
    return reply.code(400).send({ error: { code: "BAD_PICK" } });
  const roll = crypto.randomInt(1, 7);
  const won = isExact ? roll === Number(pick) : pick === "low" ? roll <= 3 : roll >= 4;
  const mult = isExact ? 570n : 194n;
  const payout = won ? (betNano * mult) / 100n : 0n;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const w = await client.query(
      "SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM' FOR UPDATE", [payload.sub]
    );
    if (BigInt(w.rows[0].balance_nano) < betNano) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "INSUFFICIENT_BALANCE" } });
    }
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano-$1+$2, version=version+1 WHERE user_id=$3 AND currency='GRAM' RETURNING balance_nano",
      [betNano.toString(), payout.toString(), payload.sub]
    );
    const round = await client.query(
      "INSERT INTO game_rounds (user_id,game,bet_nano,payout_nano,detail) VALUES ($1,'dice',$2,$3,$4) RETURNING id",
      [payload.sub, betNano.toString(), payout.toString(), JSON.stringify({ pick, roll, won })]
    );
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'dice_bet','round',$3)",
      [payload.sub, (-betNano).toString(), String(round.rows[0].id)]
    );
    if (payout > 0n) await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'dice_win','round',$3)",
      [payload.sub, payout.toString(), String(round.rows[0].id)]
    );
    await client.query("COMMIT");
    return { roll, pick, won, bet_nano: betNano.toString(), payout_nano: payout.toString(), balance_nano: String(upd.rows[0].balance_nano) };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


function minesMult(mines: number, opened: number) {
  let m = 1;
  for (let i = 0; i < opened; i++) m *= (25 - i) / (25 - mines - i);
  return m * 0.97;
}

app.post("/games/mines/start", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const betNano = BigInt(Math.round(Number((req.body as any)?.bet ?? 0) * 1e9));
  const mines = Number((req.body as any)?.mines ?? 3);
  if (betNano < 10000000n || betNano > 100000000000n)
    return reply.code(400).send({ error: { code: "BAD_BET" } });
  if (![3, 5, 10].includes(mines)) return reply.code(400).send({ error: { code: "BAD_MINES" } });
  const positions = new Set<number>();
  while (positions.size < mines) positions.add(crypto.randomInt(0, 25));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const active = await client.query(
      "SELECT id FROM game_rounds WHERE user_id=$1 AND game='mines' AND status='active'", [payload.sub]);
    if (active.rows[0]) { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "GAME_ACTIVE" } }); }
    const w = await client.query(
      "SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM' FOR UPDATE", [payload.sub]);
    if (BigInt(w.rows[0].balance_nano) < betNano) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "INSUFFICIENT_BALANCE" } });
    }
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano-$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
      [betNano.toString(), payload.sub]);
    const round = await client.query(
      "INSERT INTO game_rounds (user_id,game,bet_nano,status,detail) VALUES ($1,'mines',$2,'active',$3) RETURNING id",
      [payload.sub, betNano.toString(), JSON.stringify({ mines, positions: [...positions], opened: [] })]);
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'mines_bet','round',$3)",
      [payload.sub, (-betNano).toString(), String(round.rows[0].id)]);
    await client.query("COMMIT");
    return { round_id: round.rows[0].id, mines, opened: [], mult: 1, balance_nano: String(upd.rows[0].balance_nano) };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});

app.post("/games/mines/reveal", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const cell = Number((req.body as any)?.cell);
  if (!(cell >= 0 && cell < 25)) return reply.code(400).send({ error: { code: "BAD_CELL" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      "SELECT * FROM game_rounds WHERE user_id=$1 AND game='mines' AND status='active' FOR UPDATE", [payload.sub]);
    const round = r.rows[0];
    if (!round) { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "NO_ACTIVE_GAME" } }); }
    const d = round.detail;
    if (d.opened.includes(cell)) { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "ALREADY_OPEN" } }); }
    if (d.positions.includes(cell)) {
      await client.query("UPDATE game_rounds SET status='finished' WHERE id=$1", [round.id]);
      await client.query("COMMIT");
      return { boom: true, cell, positions: d.positions, opened: d.opened };
    }
    d.opened.push(cell);
    await client.query("UPDATE game_rounds SET detail=$1 WHERE id=$2", [JSON.stringify(d), round.id]);
    await client.query("COMMIT");
    const mult = minesMult(d.mines, d.opened.length);
    return { boom: false, cell, opened: d.opened, mult,
      cashout_nano: String(BigInt(Math.floor(Number(round.bet_nano) * mult))) };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});

app.post("/games/mines/cashout", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      "SELECT * FROM game_rounds WHERE user_id=$1 AND game='mines' AND status='active' FOR UPDATE", [payload.sub]);
    const round = r.rows[0];
    if (!round) { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "NO_ACTIVE_GAME" } }); }
    const d = round.detail;
    if (d.opened.length === 0) { await client.query("ROLLBACK"); return reply.code(400).send({ error: { code: "OPEN_A_CELL_FIRST" } }); }
    const mult = minesMult(d.mines, d.opened.length);
    const payout = BigInt(Math.floor(Number(round.bet_nano) * mult));
    await client.query("UPDATE game_rounds SET status='finished', payout_nano=$1 WHERE id=$2", [payout.toString(), round.id]);
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
      [payout.toString(), payload.sub]);
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'mines_win','round',$3)",
      [payload.sub, payout.toString(), String(round.id)]);
    await client.query("COMMIT");
    return { ok: true, mult, payout_nano: payout.toString(), positions: d.positions, opened: d.opened,
      balance_nano: String(upd.rows[0].balance_nano) };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


app.get("/gifts", async () => {
  const r = await pool.query(
    "SELECT id, name, rarity, floor_price_nano, image_url FROM gifts WHERE is_active ORDER BY floor_price_nano");
  return { gifts: r.rows };
});

app.post("/games/upgrade", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const invId = Number((req.body as any)?.inventory_id);
  const targetId = Number((req.body as any)?.target_gift_id);
  if (!invId || !targetId) return reply.code(400).send({ error: { code: "BAD_INPUT" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const src = await client.query(
      `SELECT i.id, i.status, g.name, g.floor_price_nano FROM inventory i
       JOIN gifts g ON g.id=i.gift_id WHERE i.id=$1 AND i.user_id=$2 FOR UPDATE OF i`,
      [invId, payload.sub]);
    const item = src.rows[0];
    if (!item || item.status !== "owned") {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "ITEM_NOT_OWNED" } });
    }
    const tgt = await client.query("SELECT id, name, floor_price_nano FROM gifts WHERE id=$1", [targetId]);
    const target = tgt.rows[0];
    if (!target) { await client.query("ROLLBACK"); return reply.code(404).send({ error: { code: "TARGET_NOT_FOUND" } }); }
    if (BigInt(target.floor_price_nano) <= BigInt(item.floor_price_nano)) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "TARGET_MUST_BE_HIGHER" } });
    }
    const chance = (Number(item.floor_price_nano) / Number(target.floor_price_nano)) * 0.95;
    const roll = crypto.randomInt(0, 10000) / 10000;
    const won = roll < chance;
    await client.query("UPDATE inventory SET status=$1 WHERE id=$2", [won ? "upgraded" : "burned", invId]);
    let newItemId = null;
    if (won) {
      const ins = await client.query(
        "INSERT INTO inventory (user_id,gift_id,source,acquired_price_nano) VALUES ($1,$2,'upgrade',$3) RETURNING id",
        [payload.sub, target.id, item.floor_price_nano]);
      newItemId = ins.rows[0].id;
    }
    await client.query(
      "INSERT INTO game_rounds (user_id,game,bet_nano,payout_nano,detail) VALUES ($1,'upgrade',$2,$3,$4)",
      [payload.sub, item.floor_price_nano, won ? target.floor_price_nano : 0,
       JSON.stringify({ from: item.name, to: target.name, chance, roll, won })]);
    await client.query("COMMIT");
    return { won, chance, roll, from: item.name, to: target.name, new_item_id: newItemId };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


const PLINKO_MULT: Record<string, number[]> = {
  low:  [5.3, 2.0, 1.05, 0.95, 0.5, 0.95, 1.05, 2.0, 5.3],
  med:  [12, 2.8, 1.2, 0.65, 0.4, 0.65, 1.2, 2.8, 12],
  high: [27, 3.8, 1.4, 0.3, 0.2, 0.3, 1.4, 3.8, 27],
};

app.post("/games/plinko", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const betGram = Number((req.body as any)?.bet ?? 0);
  const risk = String((req.body as any)?.risk ?? "med");
  const betNano = BigInt(Math.round(betGram * 1e9));
  if (betNano < 10000000n || betNano > 100000000000n)
    return reply.code(400).send({ error: { code: "BAD_BET", min: 0.01, max: 100 } });
  if (!PLINKO_MULT[risk]) return reply.code(400).send({ error: { code: "BAD_RISK" } });
  const path: number[] = [];
  for (let i = 0; i < 8; i++) path.push(crypto.randomInt(0, 2)); // 0 sol, 1 sag
  const slot = path.reduce((a, b) => a + b, 0);
  const mult = PLINKO_MULT[risk][slot];
  const payout = BigInt(Math.floor(Number(betNano) * mult));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const w = await client.query(
      "SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM' FOR UPDATE", [payload.sub]);
    if (BigInt(w.rows[0].balance_nano) < betNano) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "INSUFFICIENT_BALANCE" } });
    }
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano-$1+$2, version=version+1 WHERE user_id=$3 AND currency='GRAM' RETURNING balance_nano",
      [betNano.toString(), payout.toString(), payload.sub]);
    const round = await client.query(
      "INSERT INTO game_rounds (user_id,game,bet_nano,payout_nano,detail) VALUES ($1,'plinko',$2,$3,$4) RETURNING id",
      [payload.sub, betNano.toString(), payout.toString(), JSON.stringify({ risk, path, slot, mult })]);
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'plinko_bet','round',$3)",
      [payload.sub, (-betNano).toString(), String(round.rows[0].id)]);
    if (payout > 0n) await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'plinko_win','round',$3)",
      [payload.sub, payout.toString(), String(round.rows[0].id)]);
    await client.query("COMMIT");
    return { path, slot, mult, payout_nano: payout.toString(),
             balance_nano: upd.rows[0].balance_nano, multipliers: PLINKO_MULT[risk] };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


const SPIN_SEGMENTS = [0, 0.5, 1, 1.5, 2, 3, 5, 10];       // ucretli: carpanlar
const SPIN_WEIGHTS  = [30, 25, 20, 12, 7, 4, 1.5, 0.5];    // agirliklar (toplam 100)
const FREE_SEGMENTS = [0, 0.05, 0.1, 0.2, 0.5, 1];         // ucretsiz: GRAM oduller
const FREE_WEIGHTS  = [35, 30, 20, 10, 4, 1];

function weightedPick(weights: number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = crypto.randomInt(0, Math.round(total * 10)) / 10;
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r < 0) return i; }
  return weights.length - 1;
}

app.get("/games/spins/status", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const r = await pool.query(
    `SELECT 1 FROM game_rounds WHERE user_id=$1 AND game='spins'
     AND detail->>'free'='true' AND created_at::date = CURRENT_DATE LIMIT 1`, [payload.sub]);
  return { free_available: r.rows.length === 0,
           segments: SPIN_SEGMENTS, free_segments: FREE_SEGMENTS };
});

app.post("/games/spins", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const free = (req.body as any)?.free === true;
  const betGram = Number((req.body as any)?.bet ?? 0);
  const betNano = free ? 0n : BigInt(Math.round(betGram * 1e9));
  if (!free && (betNano < 10000000n || betNano > 100000000000n))
    return reply.code(400).send({ error: { code: "BAD_BET", min: 0.01, max: 100 } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (free) {
      const used = await client.query(
        `SELECT 1 FROM game_rounds WHERE user_id=$1 AND game='spins'
         AND detail->>'free'='true' AND created_at::date = CURRENT_DATE LIMIT 1`, [payload.sub]);
      if (used.rows.length > 0) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: { code: "FREE_USED_TODAY" } });
      }
    }
    const w = await client.query(
      "SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM' FOR UPDATE", [payload.sub]);
    if (BigInt(w.rows[0].balance_nano) < betNano) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "INSUFFICIENT_BALANCE" } });
    }
    const seg = free ? weightedPick(FREE_WEIGHTS) : weightedPick(SPIN_WEIGHTS);
    const mult = free ? 0 : SPIN_SEGMENTS[seg];
    const payout = free
      ? BigInt(Math.round(FREE_SEGMENTS[seg] * 1e9))
      : BigInt(Math.floor(Number(betNano) * mult));
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano-$1+$2, version=version+1 WHERE user_id=$3 AND currency='GRAM' RETURNING balance_nano",
      [betNano.toString(), payout.toString(), payload.sub]);
    const round = await client.query(
      "INSERT INTO game_rounds (user_id,game,bet_nano,payout_nano,detail) VALUES ($1,'spins',$2,$3,$4) RETURNING id",
      [payload.sub, betNano.toString(), payout.toString(),
       JSON.stringify({ free, segment: seg, mult })]);
    if (betNano > 0n) await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'spins_bet','round',$3)",
      [payload.sub, (-betNano).toString(), String(round.rows[0].id)]);
    if (payout > 0n) await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'spins_win','round',$3)",
      [payload.sub, payout.toString(), String(round.rows[0].id)]);
    await client.query("COMMIT");
    return { segment: seg, mult, free, payout_nano: payout.toString(),
             balance_nano: upd.rows[0].balance_nano,
             segments: free ? FREE_SEGMENTS : SPIN_SEGMENTS };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


const CRAFT_MODES: Record<string, { min: number; cap: number }> = {
  safe:   { min: 2,  cap: 2 },
  normal: { min: 5,  cap: 8 },
  risky:  { min: 15, cap: 100 },
};

function craftMult(mode: string): number {
  const u = crypto.randomInt(0, 10000) / 10000;
  if (mode === "safe")   return u < 0.5 ? 0.5 + u : 1.0 + (u - 0.5) * 2;        // 0.5 - 2.0
  if (mode === "normal") return u < 0.6 ? 0.2 + u * 1.33 : u < 0.9 ? 1 + (u - 0.6) * 6.7 : 3 + (u - 0.9) * 50; // 0.2 - 8
  return u < 0.7 ? 0.05 + u * 1.36 : u < 0.95 ? 1 + (u - 0.7) * 36 : 10 + (u - 0.95) * 1800; // 0.05 - 100
}

app.post("/games/crafts", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const ids = ((req.body as any)?.inventory_ids ?? []).map(Number);
  const mode = String((req.body as any)?.mode ?? "normal");
  if (!CRAFT_MODES[mode]) return reply.code(400).send({ error: { code: "BAD_MODE" } });
  if (ids.length < 2 || ids.length > 10 || new Set(ids).size !== ids.length || ids.some((x: number) => !x))
    return reply.code(400).send({ error: { code: "NEED_2_TO_10_ITEMS" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const src = await client.query(
      `SELECT i.id, g.name, g.floor_price_nano FROM inventory i
       JOIN gifts g ON g.id=i.gift_id
       WHERE i.id = ANY($1) AND i.user_id=$2 AND i.status='owned' FOR UPDATE OF i`,
      [ids, payload.sub]);
    if (src.rows.length !== ids.length) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "ITEMS_NOT_OWNED" } });
    }
    const total = src.rows.reduce((a: number, r: any) => a + Number(r.floor_price_nano), 0);
    if (total < CRAFT_MODES[mode].min * 1e9) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "BELOW_MIN", min: CRAFT_MODES[mode].min } });
    }
    const mult = Math.min(craftMult(mode), CRAFT_MODES[mode].cap);
    const targetValue = total * mult;
    const gifts = await client.query(
      "SELECT id, name, floor_price_nano FROM gifts ORDER BY floor_price_nano");
    let best = gifts.rows[0];
    for (const g of gifts.rows)
      if (Number(g.floor_price_nano) <= targetValue) best = g;
    const remainder = Math.max(0, Math.round(targetValue - Number(best.floor_price_nano)));
    await client.query("UPDATE inventory SET status='crafted' WHERE id = ANY($1)", [ids]);
    const ins = await client.query(
      "INSERT INTO inventory (user_id,gift_id,source,acquired_price_nano) VALUES ($1,$2,'craft',$3) RETURNING id",
      [payload.sub, best.id, Math.round(total).toString()]);
    let balance = null;
    if (remainder > 0) {
      const upd = await client.query(
        "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
        [remainder.toString(), payload.sub]);
      balance = upd.rows[0].balance_nano;
    }
    await client.query(
      "INSERT INTO game_rounds (user_id,game,bet_nano,payout_nano,detail) VALUES ($1,'crafts',$2,$3,$4)",
      [payload.sub, Math.round(total).toString(),
       (Number(best.floor_price_nano) + remainder).toString(),
       JSON.stringify({ mode, items: src.rows.map((r: any) => r.name), mult, result: best.name, remainder })]);
    await client.query("COMMIT");
    return { mode, mult, total_nano: Math.round(total).toString(),
             result: { id: ins.rows[0].id, name: best.name, floor_price_nano: best.floor_price_nano },
             remainder_nano: remainder.toString(), balance_nano: balance,
             burned: src.rows.map((r: any) => r.name) };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


// ---------- Rocket (crash) ----------
type RocketBet = { userId: number; name: string; betNano: bigint; roundRowId: string;
                   cashoutMult: number | null; payoutNano: bigint };
const rocket = {
  id: 0, phase: "waiting" as "waiting" | "flying" | "crashed",
  phaseEndsAt: Date.now() + 6000, flightStartedAt: 0,
  crashPoint: 1, bets: new Map<number, RocketBet>(),
  history: [] as number[],
};
function rocketCrashPoint(): number {
  const u = crypto.randomInt(0, 10000) / 10000;
  if (u < 0.03) return 1.0;                       // %3 aninda patlama
  return Math.min(100, Math.floor((0.97 / (1 - u)) * 100) / 100);
}
function rocketMult(): number {
  if (rocket.phase !== "flying") return rocket.phase === "crashed" ? rocket.crashPoint : 1;
  const t = (Date.now() - rocket.flightStartedAt) / 1000;
  return Math.exp(0.12 * t);
}
async function rocketTick() {
  const now = Date.now();
  if (rocket.phase === "waiting" && now >= rocket.phaseEndsAt) {
    rocket.phase = "flying";
    rocket.flightStartedAt = now;
    rocket.crashPoint = rocketCrashPoint();
  } else if (rocket.phase === "flying" && rocketMult() >= rocket.crashPoint) {
    rocket.phase = "crashed";
    rocket.phaseEndsAt = now + 3500;
    rocket.history.unshift(rocket.crashPoint);
    rocket.history = rocket.history.slice(0, 15);
    for (const b of rocket.bets.values())
      if (b.cashoutMult === null)
        await pool.query("UPDATE game_rounds SET status='finished', payout_nano=0 WHERE id=$1", [b.roundRowId]);
  } else if (rocket.phase === "crashed" && now >= rocket.phaseEndsAt) {
    rocket.id++;
    rocket.phase = "waiting";
    rocket.phaseEndsAt = now + 6000;
    rocket.bets.clear();
  }
}
setInterval(() => { rocketTick().catch(() => {}); }, 100);

app.get("/games/rocket/state", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const mine = rocket.bets.get(payload.sub);
  return {
    round_id: rocket.id, phase: rocket.phase,
    multiplier: Math.floor(rocketMult() * 100) / 100,
    crash_point: rocket.phase === "crashed" ? rocket.crashPoint : null,
    ms_left: Math.max(0, rocket.phaseEndsAt - Date.now()),
    history: rocket.history,
    players: [...rocket.bets.values()].map(b => ({
      name: b.name, bet_nano: b.betNano.toString(),
      cashout_mult: b.cashoutMult,
      payout_nano: b.payoutNano.toString(),
    })),
    my_bet: mine ? { bet_nano: mine.betNano.toString(), cashout_mult: mine.cashoutMult,
                      payout_nano: mine.payoutNano.toString() } : null,
  };
});

app.post("/games/rocket/bet", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  if (rocket.phase !== "waiting")
    return reply.code(400).send({ error: { code: "ROUND_STARTED" } });
  if (rocket.bets.has(payload.sub))
    return reply.code(400).send({ error: { code: "ALREADY_BET" } });
  const betGram = Number((req.body as any)?.bet ?? 0);
  const betNano = BigInt(Math.round(betGram * 1e9));
  if (betNano < 10000000n || betNano > 100000000000n)
    return reply.code(400).send({ error: { code: "BAD_BET", min: 0.01, max: 100 } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const w = await client.query(
      "SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM' FOR UPDATE", [payload.sub]);
    if (BigInt(w.rows[0].balance_nano) < betNano) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "INSUFFICIENT_BALANCE" } });
    }
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano-$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
      [betNano.toString(), payload.sub]);
    const round = await client.query(
      "INSERT INTO game_rounds (user_id,game,bet_nano,payout_nano,status,detail) VALUES ($1,'rocket',$2,0,'active',$3) RETURNING id",
      [payload.sub, betNano.toString(), JSON.stringify({ rocket_round: rocket.id })]);
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'rocket_bet','round',$3)",
      [payload.sub, (-betNano).toString(), String(round.rows[0].id)]);
    const u = await client.query("SELECT first_name, username FROM users WHERE id=$1", [payload.sub]);
    await client.query("COMMIT");
    rocket.bets.set(payload.sub, {
      userId: payload.sub,
      name: u.rows[0].first_name || u.rows[0].username || "Player",
      betNano, roundRowId: String(round.rows[0].id),
      cashoutMult: null, payoutNano: 0n,
    });
    return { ok: true, balance_nano: upd.rows[0].balance_nano };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});

app.post("/games/rocket/cashout", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const bet = rocket.bets.get(payload.sub);
  if (!bet || bet.cashoutMult !== null)
    return reply.code(400).send({ error: { code: "NO_ACTIVE_BET" } });
  if (rocket.phase !== "flying" || rocketMult() >= rocket.crashPoint)
    return reply.code(400).send({ error: { code: "TOO_LATE" } });
  const mult = Math.floor(rocketMult() * 100) / 100;
  const payout = BigInt(Math.floor(Number(bet.betNano) * mult));
  bet.cashoutMult = mult; bet.payoutNano = payout;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
      [payout.toString(), payload.sub]);
    await client.query(
      "UPDATE game_rounds SET status='finished', payout_nano=$1, detail=detail || $2 WHERE id=$3",
      [payout.toString(), JSON.stringify({ cashout_mult: mult }), bet.roundRowId]);
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'rocket_win','round',$3)",
      [payload.sub, payout.toString(), bet.roundRowId]);
    await client.query("COMMIT");
    return { mult, payout_nano: payout.toString(), balance_nano: upd.rows[0].balance_nano };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


// ---------- PvP duels ----------
app.get("/games/pvp/duels", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const open = await pool.query(
    `SELECT d.id, d.bet_nano, d.creator_id, u.first_name, u.username
     FROM pvp_duels d JOIN users u ON u.id=d.creator_id
     WHERE d.status='open' ORDER BY d.created_at DESC LIMIT 30`);
  const mine = await pool.query(
    `SELECT d.id, d.bet_nano, d.winner_id,
            uc.first_name AS creator_name, uo.first_name AS opponent_name
     FROM pvp_duels d
     JOIN users uc ON uc.id=d.creator_id
     LEFT JOIN users uo ON uo.id=d.opponent_id
     WHERE (d.creator_id=$1 OR d.opponent_id=$1) AND d.status='finished'
     ORDER BY d.finished_at DESC LIMIT 10`, [payload.sub]);
  return {
    duels: open.rows.map(d => ({ ...d, mine: Number(d.creator_id) === Number(payload.sub) })),
    history: mine.rows.map(d => ({ ...d, won: Number(d.winner_id) === Number(payload.sub) })),
  };
});

app.post("/games/pvp/create", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const betNano = BigInt(Math.round(Number((req.body as any)?.bet ?? 0) * 1e9));
  if (betNano < 100000000n || betNano > 500000000000n)
    return reply.code(400).send({ error: { code: "BAD_BET", min: 0.1, max: 500 } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const w = await client.query(
      "SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM' FOR UPDATE", [payload.sub]);
    if (BigInt(w.rows[0].balance_nano) < betNano) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "INSUFFICIENT_BALANCE" } });
    }
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano-$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
      [betNano.toString(), payload.sub]);
    const duel = await client.query(
      "INSERT INTO pvp_duels (creator_id,bet_nano) VALUES ($1,$2) RETURNING id",
      [payload.sub, betNano.toString()]);
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'pvp_bet','duel',$3)",
      [payload.sub, (-betNano).toString(), String(duel.rows[0].id)]);
    await client.query("COMMIT");
    return { duel_id: duel.rows[0].id, balance_nano: upd.rows[0].balance_nano };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});

app.post("/games/pvp/:id/join", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const d = await client.query("SELECT * FROM pvp_duels WHERE id=$1 FOR UPDATE", [(req.params as any).id]);
    const duel = d.rows[0];
    if (!duel || duel.status !== "open" || Number(duel.creator_id) === Number(payload.sub)) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "DUEL_NOT_OPEN" } });
    }
    const betNano = BigInt(duel.bet_nano);
    const w = await client.query("SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM' FOR UPDATE", [payload.sub]);
    if (BigInt(w.rows[0].balance_nano) < betNano) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "INSUFFICIENT_BALANCE" } });
    }
    await client.query("UPDATE wallets SET balance_nano=balance_nano-$1, version=version+1 WHERE user_id=$2 AND currency='GRAM'", [betNano.toString(), payload.sub]);
    await client.query("INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'pvp_bet','duel',$3)", [payload.sub, (-betNano).toString(), String(duel.id)]);
    const winnerId = crypto.randomInt(0, 2) === 0 ? Number(duel.creator_id) : payload.sub;
    const payout = (betNano * 2n * 95n) / 100n;
    await client.query("UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM'", [payout.toString(), winnerId]);
    await client.query("INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'pvp_win','duel',$3)", [winnerId, payout.toString(), String(duel.id)]);
    await client.query("UPDATE pvp_duels SET opponent_id=$1, winner_id=$2, status='finished', finished_at=now() WHERE id=$3", [payload.sub, winnerId, duel.id]);
    const names = await client.query("SELECT id, first_name FROM users WHERE id IN ($1,$2)", [duel.creator_id, payload.sub]);
    const bal = await client.query("SELECT balance_nano FROM wallets WHERE user_id=$1 AND currency='GRAM'", [payload.sub]);
    await client.query("COMMIT");
    return { won: winnerId === Number(payload.sub), payout_nano: payout.toString(),
      winner_name: names.rows.find((n: any) => Number(n.id) === winnerId)?.first_name ?? "Player",
      balance_nano: bal.rows[0].balance_nano };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});

app.post("/games/pvp/:id/cancel", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const d = await client.query("SELECT * FROM pvp_duels WHERE id=$1 FOR UPDATE", [(req.params as any).id]);
    if (!d.rows[0] || d.rows[0].status !== "open" || Number(d.rows[0].creator_id) !== Number(payload.sub)) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "CANNOT_CANCEL" } });
    }
    const upd = await client.query("UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano", [d.rows[0].bet_nano, payload.sub]);
    await client.query("INSERT INTO ledger (user_id,currency,amount_nano,type,ref_type,ref_id) VALUES ($1,'GRAM',$2,'pvp_refund','duel',$3)", [payload.sub, d.rows[0].bet_nano, String(d.rows[0].id)]);
    await client.query("UPDATE pvp_duels SET status='cancelled', finished_at=now() WHERE id=$1", [d.rows[0].id]);
    await client.query("COMMIT");
    return { ok: true, balance_nano: upd.rows[0].balance_nano };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});


// ---------- Leaderboard ----------
app.get("/leaderboard", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const rows = await pool.query(
    `SELECT u.id, u.first_name, u.username, u.avatar_url, u.level,
            COALESCE(SUM(l.amount_nano) FILTER (WHERE l.amount_nano > 0 AND l.type LIKE '%_win'), 0) AS won_nano,
            COALESCE(-SUM(l.amount_nano) FILTER (WHERE l.amount_nano < 0 AND l.type LIKE '%_bet'), 0) AS wagered_nano
     FROM users u LEFT JOIN ledger l ON l.user_id = u.id AND l.currency='GRAM'
     WHERE u.is_banned = false
     GROUP BY u.id
     ORDER BY won_nano DESC, wagered_nano DESC
     LIMIT 20`);
  const me = await pool.query(
    `SELECT COUNT(*) + 1 AS rank FROM (
       SELECT u.id, COALESCE(SUM(l.amount_nano) FILTER (WHERE l.amount_nano > 0 AND l.type LIKE '%_win'), 0) AS won
       FROM users u LEFT JOIN ledger l ON l.user_id = u.id AND l.currency='GRAM'
       GROUP BY u.id) t
     WHERE t.won > (SELECT COALESCE(SUM(amount_nano),0) FROM ledger
                    WHERE user_id=$1 AND currency='GRAM' AND amount_nano > 0 AND type LIKE '%_win')`,
    [payload.sub]);
  return {
    top: rows.rows.map((r: any, i: number) => ({ rank: i + 1, ...r, me: Number(r.id) === Number(payload.sub) })),
    my_rank: Number(me.rows[0].rank),
  };
});


// ---------- Profile ----------
app.get("/profile", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const u = await pool.query(
    "SELECT id, first_name, username, avatar_url, level, xp, ref_code, created_at FROM users WHERE id=$1",
    [payload.sub]);
  const stats = await pool.query(
    `SELECT
       COALESCE(-SUM(amount_nano) FILTER (WHERE amount_nano < 0 AND type LIKE '%_bet'), 0) AS wagered_nano,
       COALESCE(SUM(amount_nano) FILTER (WHERE amount_nano > 0 AND type LIKE '%_win'), 0) AS won_nano,
       COALESCE(MAX(amount_nano) FILTER (WHERE amount_nano > 0 AND type LIKE '%_win'), 0) AS biggest_win_nano,
       COUNT(*) FILTER (WHERE type LIKE '%_bet') AS bets
     FROM ledger WHERE user_id=$1 AND currency='GRAM'`, [payload.sub]);
  const inv = await pool.query(
    `SELECT COUNT(*) AS cnt, COALESCE(SUM(g.floor_price_nano),0) AS value_nano
     FROM inventory i JOIN gifts g ON g.id=i.gift_id
     WHERE i.user_id=$1 AND i.status='owned'`, [payload.sub]);
  const refs = await pool.query(
    "SELECT COUNT(*) AS cnt FROM users WHERE referrer_id=$1", [payload.sub]);
  const wageredGram = Number(stats.rows[0].wagered_nano) / 1e9;
  const xp = Math.floor(wageredGram);
  const level = 1 + Math.floor(Math.sqrt(xp / 10));
  await pool.query("UPDATE users SET level=$1, xp=$2 WHERE id=$3", [level, xp, payload.sub]);
  return {
    user: u.rows[0], stats: stats.rows[0],
    inventory: inv.rows[0], referrals: Number(refs.rows[0].cnt),
    xp, level, next_level_xp: Math.pow(level, 2) * 10,
  };
});


// ---------- FREE24 daily bonus ----------
const BONUS_TABLE: [number, number][] = [
  [0.1, 40], [0.2, 25], [0.3, 15], [0.5, 10], [1, 6], [2, 3], [5, 1],
];
app.get("/bonus/status", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const u = await pool.query("SELECT last_bonus_at, bonus_streak FROM users WHERE id=$1", [payload.sub]);
  const last = u.rows[0].last_bonus_at ? new Date(u.rows[0].last_bonus_at).getTime() : 0;
  const nextAt = last + 24 * 3600 * 1000;
  return { available: Date.now() >= nextAt, next_at: nextAt, streak: u.rows[0].bonus_streak };
});

app.post("/bonus/claim", async (req, reply) => {
  const payload = requireUser(req);
  if (!payload) return reply.code(401).send({ error: { code: "UNAUTHORIZED" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const u = await client.query(
      "SELECT last_bonus_at, bonus_streak FROM users WHERE id=$1 FOR UPDATE", [payload.sub]);
    const last = u.rows[0].last_bonus_at ? new Date(u.rows[0].last_bonus_at).getTime() : 0;
    if (Date.now() < last + 24 * 3600 * 1000) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: { code: "BONUS_NOT_READY", next_at: last + 24 * 3600 * 1000 } });
    }
    const streak = (last && Date.now() < last + 48 * 3600 * 1000)
      ? u.rows[0].bonus_streak + 1 : 1;
    let roll = crypto.randomInt(0, 100), base = 0.1;
    for (const [amt, w] of BONUS_TABLE) { if (roll < w) { base = amt; break; } roll -= w; }
    const mult = 1 + 0.1 * Math.min(streak - 1, 10);
    const rewardNano = BigInt(Math.round(base * mult * 1e9));
    const upd = await client.query(
      "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
      [rewardNano.toString(), payload.sub]);
    await client.query(
      "INSERT INTO ledger (user_id,currency,amount_nano,type) VALUES ($1,'GRAM',$2,'daily_bonus')",
      [payload.sub, rewardNano.toString()]);
    await client.query(
      "UPDATE users SET last_bonus_at=now(), bonus_streak=$1 WHERE id=$2", [streak, payload.sub]);
    await client.query("COMMIT");
    return { reward_nano: rewardNano.toString(), base, streak, balance_nano: upd.rows[0].balance_nano };
  } catch (e) { await client.query("ROLLBACK"); throw e; }
  finally { client.release(); }
});

// ---- Admin ----
function requireAdmin(req: any, reply: any) {
  const secret = process.env.ADMIN_SECRET ?? "";
  if (!secret || req.headers["x-admin-secret"] !== secret) {
    reply.code(401).send({ error: { code: "ADMIN_UNAUTHORIZED" } });
    return false;
  }
  return true;
}
app.get("/admin/stats", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const q = async (sql: string) => (await pool.query(sql)).rows[0];
  return {
    users: (await q("SELECT count(*)::int c FROM users")).c,
    inventory_owned: (await q("SELECT count(*)::int c FROM inventory WHERE status='owned'")).c,
    vault_gifts: (await q("SELECT count(*)::int c FROM vault_gifts")).c,
    withdraw_pending: (await q("SELECT count(*)::int c FROM withdraw_jobs WHERE status='pending'")).c,
    withdraw_failed: (await q("SELECT count(*)::int c FROM withdraw_jobs WHERE status='failed'")).c,
    total_balance_nano: (await q("SELECT coalesce(sum(balance_nano),0) s FROM wallets WHERE currency='GRAM'")).s,
    ledger_24h: (await q("SELECT count(*)::int c FROM ledger WHERE created_at > now()-interval '24 hours'")).c,
  };
});
app.get("/admin/gifts", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const r = await pool.query("SELECT id,slug,name,floor_price_nano,stars_price,is_unique,is_active,tg_gift_id FROM gifts ORDER BY floor_price_nano DESC, id");
  return { gifts: r.rows };
});
app.post("/admin/gifts/:id/price", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const gram = Number((req.body as any)?.gram);
  if (!(gram >= 0)) return reply.code(400).send({ error: { code: "BAD_PRICE" } });
  const nano = BigInt(Math.round(gram * 1e9)).toString();
  const r = await pool.query("UPDATE gifts SET floor_price_nano=$1 WHERE id=$2 RETURNING id,name,floor_price_nano", [nano, (req.params as any).id]);
  return { ok: true, gift: r.rows[0] };
});
app.get("/admin/users", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const r = await pool.query(
    `SELECT u.id,u.telegram_id,u.username,u.first_name,u.level,u.is_banned,w.balance_nano
     FROM users u LEFT JOIN wallets w ON w.user_id=u.id AND w.currency='GRAM'
     ORDER BY u.id DESC LIMIT 100`);
  return { users: r.rows };
});
app.post("/admin/users/:id/balance", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const gram = Number((req.body as any)?.gram);
  if (!gram) return reply.code(400).send({ error: { code: "BAD_AMOUNT" } });
  const nano = BigInt(Math.round(gram * 1e9)).toString();
  const uid = (req.params as any).id;
  const w = await pool.query(
    "UPDATE wallets SET balance_nano=balance_nano+$1, version=version+1 WHERE user_id=$2 AND currency='GRAM' RETURNING balance_nano",
    [nano, uid]);
  if (!w.rows[0]) return reply.code(404).send({ error: { code: "NO_WALLET" } });
  await pool.query("INSERT INTO ledger (user_id,currency,amount_nano,type) VALUES ($1,'GRAM',$2,'admin_adjust')", [uid, nano]);
  return { ok: true, balance_nano: w.rows[0].balance_nano };
});
app.get("/admin/vault", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const r = await pool.query(
    `SELECT v.id,v.saved_id,v.unique_slug,v.title,v.num,v.from_tg_id,v.status,v.created_at,u.username
     FROM vault_gifts v LEFT JOIN users u ON u.id=v.user_id ORDER BY v.id DESC LIMIT 100`);
  return { vault_gifts: r.rows };
});
app.get("/admin/withdraws", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const r = await pool.query(
    `SELECT w.id,w.status,w.error,w.created_at,w.done_at,u.username,g.name AS gift
     FROM withdraw_jobs w JOIN users u ON u.id=w.user_id
     JOIN inventory i ON i.id=w.inventory_id JOIN gifts g ON g.id=i.gift_id
     ORDER BY w.id DESC LIMIT 100`);
  return { withdraws: r.rows };
});
app.post("/admin/withdraws/:id/retry", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const r = await pool.query(
    "UPDATE withdraw_jobs SET status='pending', error=NULL WHERE id=$1 AND status='failed' RETURNING id, inventory_id",
    [(req.params as any).id]);
  if (!r.rows[0]) return reply.code(404).send({ error: { code: "NOT_FAILED" } });
  await pool.query("UPDATE inventory SET status='withdrawing' WHERE id=$1", [r.rows[0].inventory_id]);
  return { ok: true };
});

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: "0.0.0.0" });
