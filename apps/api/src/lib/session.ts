/**
 * Sessions and API tokens.
 *
 * A raw token is shown to the client exactly once (cookie for the web app,
 * "Authorization: Bearer" for MCP / scripts). Only its SHA-256 is stored, so a
 * leaked database cannot be replayed as logins.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { and, eq, lt } from "drizzle-orm";
import { db } from "../db/client.js";
import { sessions } from "../db/schema.js";
import { WEB_ORIGIN } from "./env.js";
import { nowIso } from "../util.js";

export const SESSION_COOKIE = "dms_session";
export const OAUTH_STATE_COOKIE = "dms_oauth_state";
const WEB_SESSION_DAYS = 60;

export type SessionKind = "web" | "api";

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function newToken(prefix: "dms_s" | "dms_t"): string {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

export function createSession(
  userId: string,
  kind: SessionKind,
  opts: { name?: string; userAgent?: string | null } = {},
): { token: string; id: string; expiresAt: string | null } {
  const token = newToken(kind === "web" ? "dms_s" : "dms_t");
  const id = hashToken(token);
  const ts = nowIso();
  const expiresAt =
    kind === "web"
      ? new Date(Date.now() + WEB_SESSION_DAYS * 86400_000).toISOString()
      : null;
  db.insert(sessions)
    .values({
      id,
      userId,
      kind,
      name: opts.name ?? null,
      userAgent: opts.userAgent?.slice(0, 300) ?? null,
      createdAt: ts,
      lastUsedAt: ts,
      expiresAt,
    })
    .run();
  return { token, id, expiresAt };
}

/** Resolve a raw token to its session row (null if unknown or expired). */
export function lookupSession(raw: string | undefined | null) {
  if (!raw || raw.length < 20 || raw.length > 200) return null;
  const id = hashToken(raw);
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get();
  if (!row) return null;
  // Constant-time confirm (the lookup above is by hash, but be explicit).
  const a = Buffer.from(row.id, "hex");
  const b = Buffer.from(id, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (row.expiresAt && row.expiresAt < nowIso()) {
    db.delete(sessions).where(eq(sessions.id, row.id)).run();
    return null;
  }
  // Touch at most every 10 minutes; slide web sessions forward.
  const last = Date.parse(row.lastUsedAt);
  if (!Number.isFinite(last) || Date.now() - last > 10 * 60_000) {
    const patch: { lastUsedAt: string; expiresAt?: string } = { lastUsedAt: nowIso() };
    if (row.kind === "web") {
      patch.expiresAt = new Date(Date.now() + WEB_SESSION_DAYS * 86400_000).toISOString();
    }
    db.update(sessions).set(patch).where(eq(sessions.id, row.id)).run();
  }
  return row;
}

export function revokeSession(id: string, userId?: string) {
  const where = userId
    ? and(eq(sessions.id, id), eq(sessions.userId, userId))
    : eq(sessions.id, id);
  return db.delete(sessions).where(where).run().changes;
}

export function pruneExpiredSessions() {
  db.delete(sessions).where(lt(sessions.expiresAt, nowIso())).run();
}

function secureCookies(): boolean {
  if (process.env.DMS_INSECURE_COOKIES === "1") return false;
  return WEB_ORIGIN.startsWith("https://");
}

function cookieAttrs(maxAgeSec: number): string {
  return [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    secureCookies() ? "Secure" : "",
    `Max-Age=${maxAgeSec}`,
  ]
    .filter(Boolean)
    .join("; ");
}

export function setCookie(c: Context, name: string, value: string, maxAgeSec: number) {
  c.header("Set-Cookie", `${name}=${value}; ${cookieAttrs(maxAgeSec)}`, { append: true });
}

export function clearCookie(c: Context, name: string) {
  c.header("Set-Cookie", `${name}=; ${cookieAttrs(0)}`, { append: true });
}

export function readCookie(c: Context, name: string): string | undefined {
  const header = c.req.header("Cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return undefined;
}

/** Start a browser session: create row + set the HttpOnly cookie. */
export function startWebSession(c: Context, userId: string) {
  const s = createSession(userId, "web", { userAgent: c.req.header("User-Agent") });
  setCookie(c, SESSION_COOKIE, s.token, WEB_SESSION_DAYS * 86400);
  return s;
}

/** Legacy X-User-Id + implicit dev user: only with DMS_DEV_AUTH=1 (local development). */
export function devAuthEnabled(): boolean {
  return process.env.DMS_DEV_AUTH === "1";
}
