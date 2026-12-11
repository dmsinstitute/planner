/**
 * Small in-memory fixed-window limiter (single API process). Enough to stop
 * password guessing and sign-up floods on one box; resets on restart.
 */
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export function rateLimit(key: string, max: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count += 1;
  if (buckets.size > 50_000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
  }
  return { ok: b.count <= max, retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
}

/** Client IP behind Cloudflare → Caddy. Falls back to "unknown". */
export function clientIp(header: (name: string) => string | undefined): string {
  return (
    header("CF-Connecting-IP") ??
    header("X-Forwarded-For")?.split(",")[0]?.trim() ??
    header("X-Real-IP") ??
    "unknown"
  );
}
