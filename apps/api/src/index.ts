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

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: "0.0.0.0" });
