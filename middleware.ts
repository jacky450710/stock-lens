import { NextResponse, type NextRequest } from "next/server";

// /api/* rate limit: 60 req / 10s per IP. In-memory per isolate (best-effort on edge).
const LIMIT = 60;
const WINDOW_MS = 10_000;
const hits = new Map<string, number[]>();

export function middleware(req: NextRequest) {
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (arr.length >= LIMIT) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "10" } });
  }
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 10000) hits.clear();
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
