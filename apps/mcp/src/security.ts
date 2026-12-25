import { createHash } from "node:crypto";
import type { Request } from "express";
import { z } from "zod";

const securitySchema = z.object({
  MCP_ALLOWED_ORIGINS: z.string().default(""),
  MCP_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).max(10_000).default(120),
  MCP_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).max(3_600).default(60),
  MCP_TRUST_PROXY: z.enum(["true", "false"]).default("false"),
});

type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export type McpSecurityConfig = {
  allowedOrigins: Set<string>;
  rateLimitMaxRequests: number;
  rateLimitWindowMs: number;
  trustProxy: boolean;
};

export function loadMcpSecurityConfig(environment: NodeJS.ProcessEnv): McpSecurityConfig {
  const value = securitySchema.parse(environment);
  return {
    allowedOrigins: new Set(
      value.MCP_ALLOWED_ORIGINS.split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
    rateLimitMaxRequests: value.MCP_RATE_LIMIT_MAX_REQUESTS,
    rateLimitWindowMs: value.MCP_RATE_LIMIT_WINDOW_SECONDS * 1_000,
    trustProxy: value.MCP_TRUST_PROXY === "true",
  };
}

/** Native MCP clients do not send Origin. When Origin is present, it must be opted in. */
export function isAllowedOrigin(origin: string | undefined, allowedOrigins: Set<string>): boolean {
  return origin === undefined || allowedOrigins.has(origin);
}

export function requestIp(request: Pick<Request, "header">, trustProxy: boolean): string {
  if (!trustProxy) return "direct";
  return request.header("x-forwarded-for")?.split(",")[0]?.trim() || "direct";
}

/** Keep only a non-reversible token fingerprint in process memory and rate-limit keys. */
export function tokenFingerprint(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** An IPv6 network hands one subscriber a whole /64, so its addresses count as one source. */
export function addressSource(address: string): string {
  if (!address.includes(":") || address.toLowerCase().startsWith("::ffff:")) return address;
  const [head = "", tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(gap).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => group.toLowerCase().replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/**
 * Bounds how many tokens nohmi has not yet accepted one address may try. Accepted tokens are
 * remembered and exempt, so an address shared by many people never locks out a working connection.
 */
export function createNewTokenLimiter(options: {
  maxAccepted?: number;
  maxRequests: number;
  now?: () => number;
  windowMs: number;
}) {
  const limiter = createFixedWindowRateLimiter(options);
  const accepted = new Set<string>();
  const maxAccepted = options.maxAccepted ?? 10_000;
  return {
    check: (fingerprint: string, address: string): RateLimitResult =>
      accepted.has(fingerprint) ? { allowed: true } : limiter.check(addressSource(address)),
    accept(fingerprint: string) {
      accepted.delete(fingerprint);
      accepted.add(fingerprint);
      const oldest = accepted.values().next().value;
      if (accepted.size > maxAccepted && oldest !== undefined) accepted.delete(oldest);
    },
    refuse: (fingerprint: string) => void accepted.delete(fingerprint),
  };
}

export function createFixedWindowRateLimiter(options: {
  maxEntries?: number;
  maxRequests: number;
  now?: () => number;
  windowMs: number;
}): { check: (key: string) => RateLimitResult } {
  const buckets = new Map<string, { count: number; startedAt: number }>();
  const maxEntries = options.maxEntries ?? 10_000;
  const now = options.now ?? Date.now;

  return {
    check(key) {
      const current = now();
      const bucket = buckets.get(key);
      if (!bucket || current - bucket.startedAt >= options.windowMs) {
        if (!bucket) evictRateLimitBuckets(buckets, current, options.windowMs, maxEntries);
        buckets.set(key, { count: 1, startedAt: current });
        return { allowed: true };
      }
      if (bucket.count >= options.maxRequests) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((options.windowMs - (current - bucket.startedAt)) / 1_000),
          ),
        };
      }
      bucket.count += 1;
      return { allowed: true };
    },
  };
}

function evictRateLimitBuckets(
  buckets: Map<string, { count: number; startedAt: number }>,
  current: number,
  windowMs: number,
  maxEntries: number,
): void {
  if (buckets.size < maxEntries) return;
  for (const [key, bucket] of buckets) {
    if (current - bucket.startedAt >= windowMs) buckets.delete(key);
  }
  if (buckets.size < maxEntries) return;
  const oldestKey = buckets.keys().next().value;
  if (oldestKey !== undefined) buckets.delete(oldestKey);
}
