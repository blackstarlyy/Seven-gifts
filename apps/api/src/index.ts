import Fastify from "fastify";
import cors from "@fastify/cors";
import pg from "pg";
import { Redis } from "ioredis";

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const redis = new Redis(process.env.REDIS_URL ?? "redis://redis:6379");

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

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: "0.0.0.0" });
