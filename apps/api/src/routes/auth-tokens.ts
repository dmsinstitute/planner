/**
 * Personal API tokens (for MCP / scripts) and the list of signed-in sessions.
 * A new token's raw value is returned once and never again.
 */
import { Hono } from "hono";
import { and, desc, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.js";
import { sessions } from "../db/schema.js";
import { createSession, revokeSession } from "../lib/session.js";

export const authTokensRoute = new Hono();

function view(row: typeof sessions.$inferSelect, currentId: string | null) {
  return {
    id: row.id.slice(0, 16), // short handle; the hash itself grants nothing
    kind: row.kind,
    name: row.name,
    userAgent: row.userAgent,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    current: row.id === currentId,
  };
}

function findByHandle(userId: string, handle: string) {
  if (!/^[0-9a-f]{16}$/.test(handle)) return null;
  return (
    db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, userId))
      .all()
      .find((s) => s.id.startsWith(handle)) ?? null
  );
}

authTokensRoute.get("/", (c) => {
  const user = c.get("user");
  const rows = db
    .select()
    .from(sessions)
    .where(eq(sessions.userId, user.id))
    .orderBy(desc(sessions.lastUsedAt))
    .all();
  return c.json(rows.map((r) => view(r, c.get("sessionId"))));
});

authTokensRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = z
    .object({ name: z.string().trim().min(1).max(80) })
    .parse(await c.req.json().catch(() => ({})));
  const count = db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, user.id), eq(sessions.kind, "api")))
    .all().length;
  if (count >= 20) return c.json({ error: "Too many API tokens — revoke an old one first" }, 400);
  const s = createSession(user.id, "api", { name: body.name });
  return c.json({ token: s.token, id: s.id.slice(0, 16), name: body.name }, 201);
});

authTokensRoute.delete("/:handle", (c) => {
  const user = c.get("user");
  const row = findByHandle(user.id, c.req.param("handle"));
  if (!row) return c.json({ error: "Not found" }, 404);
  revokeSession(row.id, user.id);
  return c.json({ ok: true });
});

/** Sign out every other browser session (keeps this one and API tokens). */
authTokensRoute.post("/revoke-other-sessions", (c) => {
  const user = c.get("user");
  const current = c.get("sessionId") ?? "";
  const n = db
    .delete(sessions)
    .where(and(eq(sessions.userId, user.id), eq(sessions.kind, "web"), ne(sessions.id, current)))
    .run().changes;
  return c.json({ ok: true, revoked: n });
});
