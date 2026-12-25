import "dotenv/config";
import type { Request } from "express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { createClient } from "redis";

const redis = createClient({
  url: process.env.REDIS_URL ?? "redis://localhost:6379",
});

redis.on("error", (err) => console.error("Redis error:", err));
redis.connect().catch((err) => console.error("Redis connect failed:", err));

const keyByUser = (req: Request): string => {
  const userId = (req as Request & { user?: { id: string } }).user?.id;
  return userId ? `user:${userId}` : `ip:${ipKeyGenerator(req.ip ?? "")}`;
};

const keyByIp = (req: Request): string => `ip:${ipKeyGenerator(req.ip ?? "")}`;

const createLimiter = (
  name: string,
  limit: number,
  windowMinutes: number,
  keyGenerator = keyByUser,
) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    keyGenerator,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    // Rate limiting protects authentication and paid/expensive operations. If
    // Redis is unavailable, reject requests instead of silently disabling it.
    passOnStoreError: false,
    message: { error: "Too many requests. Please try again later." },
    store: new RedisStore({
      prefix: `rl:${name}:`,
      sendCommand: (...args: string[]) => redis.sendCommand(args),
    }),
  });

export const generalLimiter = createLimiter(
  "general",
  Number(process.env.GENERAL_RATE_LIMIT ?? 300),
  15,
);
// Authentication routes run before a user identity is available.
export const authLimiter = createLimiter("auth", 10, 15, keyByIp);
export const aiLimiter = createLimiter("ai", 20, 60);
export const uploadLimiter = createLimiter("upload", 10, 15);
export const bankSyncLimiter = createLimiter("bank-sync", 10, 60);
