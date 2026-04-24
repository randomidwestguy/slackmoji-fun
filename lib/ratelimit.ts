import Redis from "ioredis";

let client: Redis | null = null;
let clientAttempted = false;

function getClient(): Redis | null {
  if (clientAttempted) return client;
  clientAttempted = true;

  const url = process.env.REDIS_URL;
  if (!url) {
    console.warn("[ratelimit] REDIS_URL not set — rate limiting disabled.");
    return null;
  }

  try {
    client = new Redis(url, {
      maxRetriesPerRequest: 2,
      lazyConnect: false,
    });
    client.on("error", (err) => {
      console.error("[ratelimit] Redis error:", err.message);
    });
    return client;
  } catch (err) {
    console.error("[ratelimit] Failed to connect:", err);
    return null;
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetSeconds: number;
}

export async function checkRateLimit(ip: string): Promise<RateLimitResult> {
  const limit = parseInt(process.env.RATE_LIMIT_PER_HOUR || "20", 10);
  const windowSeconds = 3600;
  const redis = getClient();

  if (!redis) {
    return { allowed: true, remaining: limit, limit, resetSeconds: windowSeconds };
  }

  const key = `rl:${ip}:${Math.floor(Date.now() / 1000 / windowSeconds)}`;

  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSeconds);
    const ttl = await redis.ttl(key);

    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      limit,
      resetSeconds: ttl > 0 ? ttl : windowSeconds,
    };
  } catch (err) {
    console.error("[ratelimit] Redis op failed, allowing request:", err);
    return { allowed: true, remaining: limit, limit, resetSeconds: windowSeconds };
  }
}

export function getClientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return headers.get("x-real-ip") || "unknown";
}
