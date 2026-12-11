import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import {
  CreateContextInputSchema,
  UpdateContextInputSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import { contexts, goals, projects } from "../db/schema.js";
import {
  CONTEXT_COLORS,
  ensureFranklinContext,
  ensureLifeAreas,
} from "../services/contexts.js";
import { id, nowIso } from "../util.js";

export {
  ensureDefaultContext,
  ensureFranklinContext,
  ensureLifeAreas,
  CONTEXT_COLORS,
} from "../services/contexts.js";

export const contextsRoute = new Hono();

contextsRoute.get("/", (c) => {
  const user = c.get("user");
  ensureLifeAreas(user.id);
  const archived = c.req.query("archived");
  let rows = db
    .select()
    .from(contexts)
    .where(eq(contexts.userId, user.id))
    .orderBy(asc(contexts.sortOrder), asc(contexts.name))
    .all();
  if (archived === "1" || archived === "true") {
    rows = rows.filter((r) => r.archived);
  } else if (archived !== "all") {
    rows = rows.filter((r) => !r.archived);
  }
  const rank = (kind: string) =>
    kind === "personal" ? 0 : kind === "franklin" ? 1 : 2;
  rows = [...rows].sort(
    (a, b) =>
      rank(a.kind) - rank(b.kind) ||
      a.sortOrder - b.sortOrder ||
      a.name.localeCompare(b.name),
  );
  return c.json(rows);
});

contextsRoute.post("/", async (c) => {
  const user = c.get("user");
  ensureLifeAreas(user.id);
  const body = CreateContextInputSchema.parse(await c.req.json());
  const kind = body.kind ?? "job";

  if (kind === "personal" || kind === "franklin") {
    const existing = db
      .select()
      .from(contexts)
      .where(
        and(
          eq(contexts.userId, user.id),
          eq(contexts.kind, kind),
          eq(contexts.archived, false),
        ),
      )
      .get();
    if (existing) {
      return c.json(
        {
          error:
            kind === "personal"
              ? "Only one Personal area is allowed per user"
              : "Only one Franklin area is allowed per user",
        },
        400,
      );
    }
  }

  const ts = nowIso();
  const count = db
    .select()
    .from(contexts)
    .where(eq(contexts.userId, user.id))
    .all().length;
  const row = {
    id: id("ctx"),
    userId: user.id,
    name: body.name,
    kind,
    color: body.color ?? CONTEXT_COLORS[count % CONTEXT_COLORS.length]!,
    sortOrder: body.sortOrder ?? count,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(contexts).values(row).run();
  return c.json(row, 201);
});

contextsRoute.get("/:contextId", (c) => {
  const user = c.get("user");
  const contextId = c.req.param("contextId");
  const row = db
    .select()
    .from(contexts)
    .where(and(eq(contexts.id, contextId), eq(contexts.userId, user.id)))
    .get();
  if (!row) return c.json({ error: "Not found" }, 404);
  return c.json(row);
});

contextsRoute.patch("/:contextId", async (c) => {
  const user = c.get("user");
  const contextId = c.req.param("contextId");
  const body = UpdateContextInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(contexts)
    .where(and(eq(contexts.id, contextId), eq(contexts.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const nextKind = body.kind ?? existing.kind;
  if (
    (nextKind === "personal" || nextKind === "franklin") &&
    existing.kind !== nextKind
  ) {
    const other = db
      .select()
      .from(contexts)
      .where(
        and(
          eq(contexts.userId, user.id),
          eq(contexts.kind, nextKind),
          eq(contexts.archived, false),
        ),
      )
      .get();
    if (other && other.id !== contextId) {
      return c.json(
        {
          error:
            nextKind === "personal"
              ? "Only one Personal area is allowed per user"
              : "Only one Franklin area is allowed per user",
        },
        400,
      );
    }
  }

  if (
    (existing.kind === "personal" || existing.kind === "franklin") &&
    body.kind &&
    body.kind !== existing.kind
  ) {
    return c.json(
      {
        error: `Cannot change ${existing.kind === "personal" ? "Personal" : "Franklin"} area kind; rename it instead`,
      },
      400,
    );
  }

  if (
    (existing.kind === "personal" || existing.kind === "franklin") &&
    body.archived === true
  ) {
    return c.json(
      {
        error: `Cannot archive the ${existing.kind === "personal" ? "Personal" : "Franklin"} area`,
      },
      400,
    );
  }

  const ts = nowIso();
  const updated = {
    ...existing,
    name: body.name ?? existing.name,
    kind: nextKind,
    color: body.color === undefined ? existing.color : body.color,
    sortOrder: body.sortOrder ?? existing.sortOrder,
    archived: body.archived ?? existing.archived,
    updatedAt: ts,
  };
  db.update(contexts)
    .set({
      name: updated.name,
      kind: updated.kind,
      color: updated.color,
      sortOrder: updated.sortOrder,
      archived: updated.archived,
      updatedAt: updated.updatedAt,
    })
    .where(eq(contexts.id, contextId))
    .run();
  return c.json(updated);
});

contextsRoute.delete("/:contextId", (c) => {
  const user = c.get("user");
  const contextId = c.req.param("contextId");
  const existing = db
    .select()
    .from(contexts)
    .where(and(eq(contexts.id, contextId), eq(contexts.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.kind === "personal" || existing.kind === "franklin") {
    return c.json(
      {
        error: `Cannot delete the ${existing.kind === "personal" ? "Personal" : "Franklin"} area`,
      },
      400,
    );
  }

  const ts = nowIso();
  db.update(projects)
    .set({ contextId: null, updatedAt: ts })
    .where(eq(projects.contextId, contextId))
    .run();
  db.update(goals)
    .set({ contextId: null, updatedAt: ts })
    .where(eq(goals.contextId, contextId))
    .run();
  db.update(contexts)
    .set({ archived: true, updatedAt: ts })
    .where(eq(contexts.id, contextId))
    .run();
  return c.json({ ok: true });
});
