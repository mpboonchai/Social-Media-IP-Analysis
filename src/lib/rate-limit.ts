interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const globalLimiter = globalThis as unknown as {
  ipRateLimitMap?: Map<string, RateLimitBucket>;
};

const MAX_BUCKETS = 2000;

function getBucketMap(): Map<string, RateLimitBucket> {
  if (!globalLimiter.ipRateLimitMap) {
    globalLimiter.ipRateLimitMap = new Map();
  }
  return globalLimiter.ipRateLimitMap;
}

export function extractClientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  return realIp || "unknown";
}

export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const map = getBucketMap();
  const now = Date.now();
  const bucket = map.get(key);
  if (!bucket || now >= bucket.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordRateLimitHit(key: string, windowMs: number): void {
  const map = getBucketMap();
  const now = Date.now();
  const existing = map.get(key);
  if (!existing || now >= existing.resetAt) {
    if (map.size >= MAX_BUCKETS) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
    map.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  existing.count += 1;
}

export function resetRateLimit(key: string): void {
  getBucketMap().delete(key);
}
