import type { ApiRequest, ApiResponse } from "./types.js";
// Best-effort, per-instance request throttling for the API routes.
// Counters live in memory, so each warm function instance keeps its own;
// Vercel reuses instances, which makes this effective against a single
// client hammering an endpoint. For a hard global limit, add a WAF
// rate-limit rule in the Vercel dashboard (available on all plans).
const hits = new Map<string, number[]>(); // "bucket|ip" -> [timestamps]
const failures = new Map<string, number[]>(); // ip -> [timestamps]
const MAX_KEYS = 5000;
const FAIL_LIMIT = 10,
  FAIL_WINDOW = 15 * 60e3;

export function clientIp(req: ApiRequest) {
  const h = req.headers || {};
  const raw =
    h["x-vercel-forwarded-for"] ||
    h["x-real-ip"] ||
    h["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "unknown";
  return String(raw).split(",")[0].trim();
}

function prune(
  map: Map<string, number[]>,
  key: string,
  windowMs: number,
  now: number,
) {
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (map.size > MAX_KEYS && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, list);
  return list;
}

function tooMany(res: ApiResponse, seconds: number) {
  res.setHeader("Retry-After", String(Math.ceil(seconds)));
  res.status(429).json({ error: "Too many requests; try again later" });
  return false;
}

// Returns true when the request may proceed; otherwise sends 429 and returns false.
export function allow(
  req: ApiRequest,
  res: ApiResponse,
  bucket: string,
  limit: number,
  windowMs = 60e3,
) {
  const ip = clientIp(req),
    now = Date.now();
  const failed = prune(failures, ip, FAIL_WINDOW, now);
  if (failed.length >= FAIL_LIMIT)
    return tooMany(res, (failed[0] + FAIL_WINDOW - now) / 1000);
  const list = prune(hits, bucket + "|" + ip, windowMs, now);
  if (list.length >= limit)
    return tooMany(res, (list[0] + windowMs - now) / 1000);
  list.push(now);
  return true;
}

// Call on a wrong password: counts toward a 15-minute lockout and slows guessing.
export async function authFailed(req: ApiRequest) {
  const ip = clientIp(req),
    now = Date.now();
  prune(failures, ip, FAIL_WINDOW, now).push(now);
  await new Promise((r) => setTimeout(r, 750));
}
