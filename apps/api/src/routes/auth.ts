import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.js";
import {
  externalAccounts,
  folders,
  users,
} from "../db/schema.js";
import { normalizeEmail } from "../lib/access.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import {
  GOOGLE_CALENDAR_CONNECT_SCOPES,
  GOOGLE_SIGNIN_SCOPES,
  WEB_ORIGIN,
  googleOAuthConfigured,
  hasGoogleCalendarScope,
} from "../lib/env.js";
import { syncAllForUser } from "../services/google-sync.js";
import { id, nowIso } from "../util.js";
import { DEV_USER_ID } from "../db/seed.js";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { authMiddleware } from "../middleware/auth.js";
import { clientIp, rateLimit } from "../lib/rate-limit.js";
import {
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  clearCookie,
  devAuthEnabled,
  lookupSession,
  readCookie,
  revokeSession,
  setCookie,
  startWebSession,
} from "../lib/session.js";

export const authRoute = new Hono();

const EmailAuthSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
});

function publicUser(row: typeof users.$inferSelect) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
  };
}

function createInbox(userId: string, ts: string) {
  db.insert(folders)
    .values({
      id: id("folder"),
      userId,
      parentId: null,
      name: "Inbox",
      kind: "task",
      sortOrder: 0,
      isInbox: true,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
}

type OAuthState =
  | { purpose: "signin" }
  | { purpose: "calendar"; userId: string };

/**
 * OAuth `state` is a random nonce that must match an HttpOnly cookie set when
 * the flow started (prevents login CSRF / account mix-up). What the flow is for
 * stays on the server, keyed by the nonce, for 10 minutes.
 */
const OAUTH_TTL_MS = 10 * 60_000;
const pendingOAuth = new Map<string, { state: OAuthState; expires: number }>();

function beginOAuth(c: Parameters<typeof setCookie>[0], state: OAuthState): string {
  const now = Date.now();
  for (const [k, v] of pendingOAuth) if (v.expires < now) pendingOAuth.delete(k);
  const nonce = randomBytes(24).toString("base64url");
  pendingOAuth.set(nonce, { state, expires: now + OAUTH_TTL_MS });
  setCookie(c, OAUTH_STATE_COOKIE, nonce, OAUTH_TTL_MS / 1000);
  return nonce;
}

function finishOAuth(c: Parameters<typeof readCookie>[0], raw: string | undefined): OAuthState | null {
  const cookie = readCookie(c, OAUTH_STATE_COOKIE);
  clearCookie(c, OAUTH_STATE_COOKIE);
  if (!raw || !cookie) return null;
  const a = Buffer.from(raw);
  const b = Buffer.from(cookie);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const entry = pendingOAuth.get(raw);
  pendingOAuth.delete(raw);
  if (!entry || entry.expires < Date.now()) return null;
  return entry.state;
}

function authLimited(c: Parameters<typeof readCookie>[0], email: string) {
  const ip = clientIp((n) => c.req.header(n));
  const perIp = rateLimit(`auth-ip:${ip}`, 30, 15 * 60_000);
  const perEmail = rateLimit(`auth-email:${email}`, 10, 15 * 60_000);
  if (!perIp.ok || !perEmail.ok) {
    const retry = Math.max(perIp.retryAfterSec, perEmail.retryAfterSec);
    c.header("Retry-After", String(retry));
    return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
  }
  return null;
}

/** Development only (DMS_DEV_AUTH=1): the seeded SQLite user for Android / MCP. */
authRoute.post("/local", async (c) => {
  if (!devAuthEnabled()) return c.json({ error: "Not found" }, 404);
  const row = db.select().from(users).where(eq(users.id, DEV_USER_ID)).get();
  if (!row) return c.json({ error: "Dev user missing — run db:seed" }, 500);
  return c.json({
    user: publicUser(row),
    provider: "local",
  });
});

/**
 * Email + password. No invite code — the core app does not require one.
 * Owner emails (OWNER_EMAILS) are always allowed.
 */
authRoute.post("/register", async (c) => {
  const parsed = EmailAuthSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json(
      { error: "Email and a password of at least 8 characters" },
      400,
    );
  }
  const body = parsed.data;
  const email = normalizeEmail(body.email);
  const limited = authLimited(c, email);
  if (limited) return limited;
  const existing = db.select().from(users).where(eq(users.email, email)).get();
  if (existing) {
    if (existing.passwordHash) {
      return c.json({ error: "Account already exists — sign in instead" }, 409);
    }
    return c.json(
      { error: "This email uses Google sign-in. Continue with Google." },
      409,
    );
  }

  const ts = nowIso();
  const userId = id("user");
  const displayName = email.split("@")[0] || email;
  db.insert(users)
    .values({
      id: userId,
      email,
      displayName,
      avatarUrl: null,
      passwordHash: await hashPassword(body.password),
      maxFolderDepth: 7,
      enabledModules: null,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
  createInbox(userId, ts);
  const row = db.select().from(users).where(eq(users.id, userId)).get()!;
  startWebSession(c, row.id);
  return c.json({ user: publicUser(row), provider: "email" }, 201);
});

authRoute.post("/login", async (c) => {
  const parsed = EmailAuthSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json(
      { error: "Email and a password of at least 8 characters" },
      400,
    );
  }
  const body = parsed.data;
  const email = normalizeEmail(body.email);
  const limited = authLimited(c, email);
  if (limited) return limited;
  const row = db.select().from(users).where(eq(users.email, email)).get();
  // Same answer whether or not the account exists (no email enumeration),
  // and always run scrypt so timing doesn't reveal it either.
  const ok = await verifyPassword(
    body.password,
    row?.passwordHash ?? "scrypt:00000000000000000000000000000000:" + "00".repeat(64),
  );
  if (!row?.passwordHash || !ok) {
    return c.json(
      { error: "Wrong email or password. If you signed up with Google, use Continue with Google." },
      401,
    );
  }
  startWebSession(c, row.id);
  return c.json({ user: publicUser(row), provider: "email" });
});

/** End this browser session. */
authRoute.post("/logout", async (c) => {
  const raw = readCookie(c, SESSION_COOKIE);
  const s = raw ? lookupSession(raw) : null;
  if (s) revokeSession(s.id);
  clearCookie(c, SESSION_COOKIE);
  return c.json({ ok: true });
});

/**
 * Google OAuth status (public).
 * Sign-in uses non-sensitive scopes; Calendar is a separate Connect step.
 */
authRoute.get("/google/status", (c) => {
  const configured = googleOAuthConfigured();
  return c.json({
    configured,
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? null,
    signInScopes: GOOGLE_SIGNIN_SCOPES,
    calendarScope: "https://www.googleapis.com/auth/calendar",
  });
});

/** Start Google Sign-In (openid email profile only — no Calendar). */
authRoute.get("/google", (c) => {
  if (!googleOAuthConfigured()) {
    return c.json(
      {
        error: "Google OAuth not configured",
        hint: "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI in apps/api/.env. Use Local (this device, no account) until then.",
      },
      501,
    );
  }

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
    response_type: "code",
    scope: GOOGLE_SIGNIN_SCOPES,
    prompt: "select_account",
    include_granted_scopes: "true",
    state: beginOAuth(c, { purpose: "signin" }),
  });
  return c.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  );
});

/**
 * Incremental auth: request Calendar scope for an already-signed-in user.
 * Query: userId (must match the Planner account that will receive tokens).
 */
authRoute.get("/google/calendar", authMiddleware, (c) => {
  if (!googleOAuthConfigured()) {
    return c.json({ error: "Google OAuth not configured" }, 501);
  }

  // Always the signed-in user — never an id from the query string.
  const userId = c.get("user").id;
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) return c.json({ error: "User not found" }, 404);

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
    response_type: "code",
    scope: GOOGLE_CALENDAR_CONNECT_SCOPES,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: beginOAuth(c, { purpose: "calendar", userId }),
    login_hint: user.email,
  });
  return c.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  );
});

authRoute.get("/google/callback", async (c) => {
  if (!googleOAuthConfigured()) {
    return c.json({ error: "Google OAuth not configured" }, 501);
  }

  const err = c.req.query("error");
  if (err) {
    return c.redirect(
      `${WEB_ORIGIN}/auth/callback?error=${encodeURIComponent(err)}`,
    );
  }

  const code = c.req.query("code");
  if (!code) {
    return c.json({ error: "Missing authorization code" }, 400);
  }

  const oauthState = finishOAuth(c, c.req.query("state"));
  if (!oauthState) {
    return c.redirect(
      `${WEB_ORIGIN}/auth/callback?error=${encodeURIComponent("state_mismatch")}`,
    );
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    const text = await tokenRes.text().catch(() => "");
    console.error("Google token exchange failed", text);
    return c.redirect(
      `${WEB_ORIGIN}/auth/callback?error=${encodeURIComponent("token_exchange_failed")}`,
    );
  }

  const tokens = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    id_token?: string;
    scope?: string;
  };

  const grantedScopes = tokens.scope ?? "";

  const profileRes = await fetch(
    "https://www.googleapis.com/oauth2/v3/userinfo",
    { headers: { Authorization: `Bearer ${tokens.access_token}` } },
  );
  if (!profileRes.ok) {
    return c.redirect(
      `${WEB_ORIGIN}/auth/callback?error=${encodeURIComponent("profile_failed")}`,
    );
  }
  const profile = (await profileRes.json()) as {
    sub: string;
    email?: string;
    name?: string;
    picture?: string;
  };

  if (!profile.email) {
    return c.redirect(
      `${WEB_ORIGIN}/auth/callback?error=${encodeURIComponent("email_required")}`,
    );
  }

  const email = normalizeEmail(profile.email);
  const ts = nowIso();
  const tokenExpiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : null;

  // —— Connect Calendar (incremental) ——
  if (oauthState.purpose === "calendar") {
    const user = db
      .select()
      .from(users)
      .where(eq(users.id, oauthState.userId))
      .get();
    if (!user) {
      return c.redirect(
        `${WEB_ORIGIN}/settings?calendar=error&reason=user`,
      );
    }
    if (normalizeEmail(user.email) !== email) {
      return c.redirect(
        `${WEB_ORIGIN}/settings?calendar=error&reason=email_mismatch`,
      );
    }
    if (!hasGoogleCalendarScope(grantedScopes)) {
      return c.redirect(
        `${WEB_ORIGIN}/settings?calendar=error&reason=scope_denied`,
      );
    }

    upsertGoogleAccount({
      userId: user.id,
      profile,
      tokens,
      grantedScopes,
      ts,
      tokenExpiresAt,
    });

    try {
      await syncAllForUser(user.id);
    } catch (e) {
      console.error("syncAllForUser after calendar connect failed", e);
    }

    return c.redirect(`${WEB_ORIGIN}/settings?calendar=connected`);
  }

  // —— Sign-In ——
  // No invite code for the core app. Owner emails always succeed here.

  let user = db.select().from(users).where(eq(users.email, email)).get();
  if (!user) {
    user = db
      .select()
      .from(users)
      .all()
      .find((u) => normalizeEmail(u.email) === email);
  }

  if (!user) {
    const userId = id("user");
    db.insert(users)
      .values({
        id: userId,
        email,
        displayName: profile.name ?? email,
        avatarUrl: profile.picture ?? null,
        maxFolderDepth: 7,
        enabledModules: null,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    createInbox(userId, ts);
    user = db.select().from(users).where(eq(users.id, userId)).get()!;
  } else {
    db.update(users)
      .set({
        displayName: profile.name ?? user.displayName,
        avatarUrl: profile.picture ?? user.avatarUrl,
        updatedAt: ts,
      })
      .where(eq(users.id, user.id))
      .run();
  }

  const existingAcct = db
    .select()
    .from(externalAccounts)
    .where(
      and(
        eq(externalAccounts.userId, user.id),
        eq(externalAccounts.provider, "google"),
      ),
    )
    .get();

  // Preserve previously granted Calendar scopes on re-login (sign-in scopes only
  // in this request). New accounts get whatever Google returned (sign-in only).
  let scopesToStore = grantedScopes || GOOGLE_SIGNIN_SCOPES;
  if (existingAcct?.scopes && hasGoogleCalendarScope(existingAcct.scopes)) {
    scopesToStore = existingAcct.scopes;
  } else if (
    existingAcct &&
    existingAcct.scopes == null &&
    existingAcct.refreshToken
  ) {
    // Legacy row from before scope split — already had Calendar at login.
    scopesToStore = GOOGLE_CALENDAR_CONNECT_SCOPES;
  }

  upsertGoogleAccount({
    userId: user.id,
    profile,
    tokens,
    grantedScopes: scopesToStore,
    ts,
    tokenExpiresAt,
    existingAcct,
  });

  if (hasGoogleCalendarScope(scopesToStore)) {
    try {
      await syncAllForUser(user.id);
    } catch (e) {
      console.error("syncAllForUser after OAuth failed", e);
    }
  }

  startWebSession(c, user.id);
  return c.redirect(`${WEB_ORIGIN}/auth/callback?ok=1`);
});

function upsertGoogleAccount(args: {
  userId: string;
  profile: { sub: string; email?: string };
  tokens: {
    access_token: string;
    refresh_token?: string;
  };
  grantedScopes: string;
  ts: string;
  tokenExpiresAt: string | null;
  existingAcct?: typeof externalAccounts.$inferSelect | null;
}) {
  const existing =
    args.existingAcct ??
    db
      .select()
      .from(externalAccounts)
      .where(
        and(
          eq(externalAccounts.userId, args.userId),
          eq(externalAccounts.provider, "google"),
        ),
      )
      .get();

  if (existing) {
    const keepCalendarTokens =
      hasGoogleCalendarScope(existing.scopes) &&
      !hasGoogleCalendarScope(args.grantedScopes);
    db.update(externalAccounts)
      .set({
        externalUserId: args.profile.sub,
        email: args.profile.email ?? existing.email,
        accessToken: keepCalendarTokens
          ? existing.accessToken
          : args.tokens.access_token,
        refreshToken: keepCalendarTokens
          ? existing.refreshToken
          : (args.tokens.refresh_token ?? existing.refreshToken),
        tokenExpiresAt: keepCalendarTokens
          ? existing.tokenExpiresAt
          : args.tokenExpiresAt,
        scopes: keepCalendarTokens ? existing.scopes : args.grantedScopes,
        authError: keepCalendarTokens ? existing.authError : null,
        updatedAt: args.ts,
      })
      .where(eq(externalAccounts.id, existing.id))
      .run();
    return;
  }

  db.insert(externalAccounts)
    .values({
      id: id("acct"),
      userId: args.userId,
      provider: "google",
      externalUserId: args.profile.sub,
      email: args.profile.email ?? null,
      accessToken: args.tokens.access_token,
      refreshToken: args.tokens.refresh_token ?? null,
      tokenExpiresAt: args.tokenExpiresAt,
      scopes: args.grantedScopes,
      createdAt: args.ts,
      updatedAt: args.ts,
    })
    .run();
}
