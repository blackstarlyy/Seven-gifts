import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import fs from "fs";
import readline from "readline";

const apiId = Number(process.env.TG_API_ID);
const apiHash = process.env.TG_API_HASH;
const sessionFile = "/data/session.txt";
const saved = fs.existsSync(sessionFile) ? fs.readFileSync(sessionFile, "utf8").trim() : "";
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((res) => rl.question(q, res));

const client = new TelegramClient(new StringSession(saved), apiId, apiHash, {
  connectionRetries: 5,
});

await client.start({
  phoneNumber: async () => await ask("Vault phone (+998...): "),
  phoneCode: async () => await ask("Code from Telegram: "),
  password: async () => await ask("2FA password (if any): "),
  onError: (e) => console.log("LOGIN_ERROR", e.message),
});

fs.mkdirSync("/data", { recursive: true });
fs.writeFileSync(sessionFile, client.session.save());
const me = await client.getMe();
console.log("VAULT_LOGGED_IN", me.firstName, me.username ? "@" + me.username : "", "id=" + me.id);
rl.close();
try {
  const res = await client.invoke(new Api.payments.GetSavedStarGifts({
    peer: new Api.InputPeerSelf(), offset: "", limit: 100,
  }));
  console.log("VAULT_GIFTS_COUNT", res.gifts?.length ?? 0);
  for (const g of res.gifts || []) {
    console.log("GIFT", JSON.stringify({
      savedId: g.savedId?.toString(), msgId: g.msgId,
      giftId: g.gift?.id?.toString(), title: g.gift?.title,
      num: g.gift?.num, slug: g.gift?.slug,
      fromId: g.fromId?.userId?.toString(),
    }));
  }
} catch (e) { console.log("GIFTS_ERROR", e.message); }
console.log("Vault ready. Waiting for jobs...");
setInterval(() => {}, 60000);
