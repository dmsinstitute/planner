import type { Context, Next } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { users } from "../db/schema.js";
import { DEV_USER_ID } from "../db/seed.js";
import { corsOrigins } from "../lib/env.js";
import {
  SESSION_COOKIE,
  devAuthEnabled,
  lookupSession,
  readCookie,
} from "../lib/session.js";

export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
};

declare module "hono" {
  interface ContextVariableMap {
    user: AuthUser;
    sessionId: string | null;
    authVia: "cookie" | "bearer" | "dev";
  }
}

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
export const CSRF_HEADER = "X-DMS-CSRF";

/**
 * Cookie sessions are sent by the browser automatically, so unsafe requests
 * must prove they came from our own page: a custom header (cross-site pages
 * cannot add one without a CORS preflight we refuse) and, when present, an
 * Origin from the allow-list. Bearer tokens are not ambient and skip this.
 */
function csrfOk(c: Context): boolean {
  if (!UNSAFE.has(c.req.method)) return true;
  if (c.req.header(CSRF_HEADER) !== "1") return false;
  const origin = c.req.header("Origin");
  if (origin && !corsOrigins().includes(origin)) return false;
  return true;
}

function unauthorized(c: Context) {
  return c.json({ error: "Unauthorized", code: "auth_required" }, 401);
}

/**
 * Who is calling:
 *  1. Authorization: Bearer <api token or session token>  (MCP, scripts, apps)
 *  2. dms_session cookie                                    (web app)
 *  3. Development only (DMS_DEV_AUTH=1): X-User-Id header, else the seeded dev user.
 */
export async function authMiddleware(c: Context, next: Next) {
  let userId: string | null = null;
  let sessionId: string | null = null;
  let via: "cookie" | "bearer" | "dev" = "cookie";

  const authz = c.req.header("Authorization");
  if (authz?.startsWith("Bearer ")) {
    const s = lookupSession(authz.slice(7).trim());
    if (!s) return unauthorized(c);
    userId = s.userId;
    sessionId = s.id;
    via = "bearer";
  } else {
    const cookie = readCookie(c, SESSION_COOKIE);
    const s = cookie ? lookupSession(cookie) : null;
    if (s) {
      if (!csrfOk(c)) return c.json({ error: "Forbidden", code: "csrf" }, 403);
      userId = s.userId;
      sessionId = s.id;
      via = "cookie";
    } else if (devAuthEnabled()) {
      userId = c.req.header("X-User-Id") ?? DEV_USER_ID;
      via = "dev";
    } else {
      return unauthorized(c);
    }
  }

  const row = db.select().from(users).where(eq(users.id, userId)).get();
  if (!row) return unauthorized(c);
  c.set("user", { id: row.id, email: row.email, displayName: row.displayName });
  c.set("sessionId", sessionId);
  c.set("authVia", via);
  await next();
}
