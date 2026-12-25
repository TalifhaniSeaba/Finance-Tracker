import { createClient } from "redis";

const client = createClient({
  url: process.env.REDIS_URL,
  disableOfflineQueue: true,
});

client.on("error", (err) => console.error("Redis error:", err.message));

if (process.env.REDIS_URL) {
  client.connect().catch((err) => console.error("Redis connect failed:", err.message));
}

const versionKey = (userId: string) => `finance:version:${userId}`;

export async function getOrSet<T>(
  userId: string,
  name: string,
  load: () => Promise<T>,
  ttlSeconds = 300,
): Promise<T> {
  let key: string | null = null;

  if (client.isReady) {
    try {
      const version = (await client.get(versionKey(userId))) ?? "0";
      key = `finance:${userId}:${version}:${name}`;
      const hit = await client.get(key);
      if (hit !== null) return JSON.parse(hit) as T;
    } catch {
      // A Redis read failure falls back to the source loader below.
    }
  }

  const value = await load();

  if (key && client.isReady && value !== undefined) {
    try {
      await client.set(key, JSON.stringify(value), { EX: ttlSeconds });
    } catch {
      // Cache writes are best-effort; the source data has already been loaded.
    }
  }

  return value;
}

export async function invalidateUser(userId: string): Promise<void> {
  if (!client.isReady) return;
  try {
    await client.incr(versionKey(userId));
  } catch (err) {
    console.error("Cache invalidation failed:", err);
  }
}
