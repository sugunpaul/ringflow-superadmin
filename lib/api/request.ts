import "server-only";

import type { NextRequest } from "next/server";
import type { z } from "zod";
import { badRequest, forbidden, HttpError } from "@/lib/api/errors";
import { serverEnv } from "@/lib/env.server";
import { zodFieldErrors } from "@/lib/validation/common";
import type { RequestMeta } from "@/lib/auth/session";

const MAX_BODY_BYTES = 100 * 1024;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method.toUpperCase());
}

/** Client IP for rate limits and audit logs, honouring TRUST_PROXY reverse proxies. */
export function clientIp(req: NextRequest): string | null {
  const forwarded = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const hops = serverEnv.trustProxy;
  if (hops > 0 && forwarded.length >= hops) return forwarded[forwarded.length - hops]!.slice(0, 64);
  // Without a configured proxy, never use the left-most entry: the client
  // writes it, so it could be rotated to dodge per-IP rate limits. The
  // right-most entry was added by the hop closest to this server.
  return (forwarded[forwarded.length - 1] ?? req.headers.get("x-real-ip") ?? null)?.slice(0, 64) ?? null;
}

export function requestMeta(req: NextRequest): RequestMeta {
  return { ip: clientIp(req), userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null };
}

/**
 * CSRF protection for state-changing requests. Together with the SameSite=Strict
 * session cookie:
 *  1. the Origin (or, failing that, Sec-Fetch-Site) must be this app;
 *  2. the body must be JSON: an HTML form on another site cannot send
 *     `application/json` without a CORS preflight, which this app never allows.
 */
export function assertSameOrigin(req: NextRequest): void {
  if (isSafeMethod(req.method)) return;
  const origin = req.headers.get("origin");
  if (origin) {
    const allowed = new Set([new URL(serverEnv.appUrl).origin, req.nextUrl.origin]);
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
    if (host) allowed.add(`${proto}://${host}`);
    if (!allowed.has(origin)) throw forbidden("Cross-site request refused.");
  } else if (req.headers.get("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin") {
    throw forbidden("Cross-site request refused.");
  } else if (!req.headers.get("sec-fetch-site") && serverEnv.isProduction) {
    // Browsers always send Origin or Sec-Fetch-Site on unsafe requests.
    throw forbidden("Cross-site request refused.");
  }
  const type = (req.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/json") throw new HttpError(415, "unsupported_media_type", "Send the request body as JSON.");
}

/** Rejects MongoDB operator keys ("$where", "$gt") and dotted paths anywhere in the body (NoSQL injection). */
export function assertNoOperatorKeys(value: unknown, depth = 0): void {
  if (depth > 20) throw badRequest("The request body is nested too deeply.");
  if (Array.isArray(value)) {
    for (const v of value) assertNoOperatorKeys(v, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith("$") || k.includes(".") || k === "__proto__" || k === "constructor" || k === "prototype") {
        throw badRequest("The request contains a field name that isn't allowed.");
      }
      assertNoOperatorKeys(v, depth + 1);
    }
  }
}

/** Parses and validates a JSON body. Unknown fields are rejected by the (strict) schemas. */
export async function readJson<S extends z.ZodType>(req: NextRequest, schema: S): Promise<z.output<S>> {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large", "The request body is too large.");
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large", "The request body is too large.");
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw badRequest("The request body isn't valid JSON.");
  }
  assertNoOperatorKeys(body);
  return parseWith(schema, body);
}

export function parseWith<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new HttpError(400, "validation_failed", "Please correct the highlighted fields.", { fieldErrors: zodFieldErrors(parsed.error) });
  }
  return parsed.data;
}

/** Query string validated against a schema (invalid optional filters are ignored by the schemas' `.catch`). */
export function readQuery<S extends z.ZodType>(req: NextRequest, schema: S): z.output<S> {
  const raw = Object.fromEntries(req.nextUrl.searchParams.entries());
  assertNoOperatorKeys(raw);
  return parseWith(schema, raw);
}
