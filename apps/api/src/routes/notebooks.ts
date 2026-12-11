import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import {
  CreateNotebookInputSchema,
  CreateNoteSectionInputSchema,
  UpdateNotebookInputSchema,
  UpdateNoteSectionInputSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import { notebooks, noteSections, notes } from "../db/schema.js";
import {
  NOTEBOOK_COLORS,
  ensureDefaultNotebook,
} from "../services/notebooks.js";
import { id, nowIso } from "../util.js";

export { ensureDefaultNotebook, NOTEBOOK_COLORS };

export const notebooksRoute = new Hono();

notebooksRoute.get("/", (c) => {
  const user = c.get("user");
  ensureDefaultNotebook(user.id);
  const archived = c.req.query("archived");
  let rows = db
    .select()
    .from(notebooks)
    .where(eq(notebooks.userId, user.id))
    .orderBy(asc(notebooks.sortOrder), asc(notebooks.name))
    .all();
  if (archived === "1" || archived === "true") {
    rows = rows.filter((n) => n.archived);
  } else if (archived !== "all") {
    rows = rows.filter((n) => !n.archived);
  }
  return c.json(rows);
});

notebooksRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateNotebookInputSchema.parse(await c.req.json());
  const ts = nowIso();
  const count = db
    .select()
    .from(notebooks)
    .where(eq(notebooks.userId, user.id))
    .all().length;
  const notebook = {
    id: id("nbook"),
    userId: user.id,
    name: body.name,
    color: body.color ?? NOTEBOOK_COLORS[count % NOTEBOOK_COLORS.length]!,
    sortOrder: body.sortOrder ?? count,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(notebooks).values(notebook).run();
  const section = {
    id: id("nsec"),
    userId: user.id,
    notebookId: notebook.id,
    name: "Pages",
    color: null,
    sortOrder: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(noteSections).values(section).run();
  return c.json({ notebook, section }, 201);
});

notebooksRoute.patch("/:notebookId", async (c) => {
  const user = c.get("user");
  const notebookId = c.req.param("notebookId");
  const body = UpdateNotebookInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(notebooks)
    .where(and(eq(notebooks.id, notebookId), eq(notebooks.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  const updated = {
    ...existing,
    name: body.name ?? existing.name,
    color: body.color ?? existing.color,
    sortOrder: body.sortOrder ?? existing.sortOrder,
    archived: body.archived ?? existing.archived,
    updatedAt: ts,
  };
  db.update(notebooks)
    .set({
      name: updated.name,
      color: updated.color,
      sortOrder: updated.sortOrder,
      archived: updated.archived,
      updatedAt: updated.updatedAt,
    })
    .where(eq(notebooks.id, notebookId))
    .run();
  return c.json(updated);
});

notebooksRoute.delete("/:notebookId", (c) => {
  const user = c.get("user");
  const notebookId = c.req.param("notebookId");
  const existing = db
    .select()
    .from(notebooks)
    .where(and(eq(notebooks.id, notebookId), eq(notebooks.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const all = db
    .select()
    .from(notebooks)
    .where(and(eq(notebooks.userId, user.id), eq(notebooks.archived, false)))
    .all();
  if (all.length <= 1 && !existing.archived) {
    return c.json({ error: "Cannot delete the last notebook" }, 400);
  }
  // Soft-archive + leave notes; pages stay reachable via archived filter
  const ts = nowIso();
  db.update(notebooks)
    .set({ archived: true, updatedAt: ts })
    .where(eq(notebooks.id, notebookId))
    .run();
  return c.json({ ok: true });
});

notebooksRoute.get("/:notebookId/sections", (c) => {
  const user = c.get("user");
  const notebookId = c.req.param("notebookId");
  const notebook = db
    .select()
    .from(notebooks)
    .where(and(eq(notebooks.id, notebookId), eq(notebooks.userId, user.id)))
    .get();
  if (!notebook) return c.json({ error: "Not found" }, 404);
  const rows = db
    .select()
    .from(noteSections)
    .where(
      and(
        eq(noteSections.userId, user.id),
        eq(noteSections.notebookId, notebookId),
      ),
    )
    .orderBy(asc(noteSections.sortOrder), asc(noteSections.name))
    .all();
  return c.json(rows);
});

export const noteSectionsRoute = new Hono();

noteSectionsRoute.get("/", (c) => {
  const user = c.get("user");
  ensureDefaultNotebook(user.id);
  const notebookId = c.req.query("notebookId");
  let rows = db
    .select()
    .from(noteSections)
    .where(eq(noteSections.userId, user.id))
    .orderBy(asc(noteSections.sortOrder), asc(noteSections.name))
    .all();
  if (notebookId) rows = rows.filter((s) => s.notebookId === notebookId);
  return c.json(rows);
});

noteSectionsRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateNoteSectionInputSchema.parse(await c.req.json());
  const notebook = db
    .select()
    .from(notebooks)
    .where(and(eq(notebooks.id, body.notebookId), eq(notebooks.userId, user.id)))
    .get();
  if (!notebook) return c.json({ error: "Notebook not found" }, 404);
  const ts = nowIso();
  const count = db
    .select()
    .from(noteSections)
    .where(eq(noteSections.notebookId, body.notebookId))
    .all().length;
  const row = {
    id: id("nsec"),
    userId: user.id,
    notebookId: body.notebookId,
    name: body.name,
    color: body.color ?? null,
    sortOrder: body.sortOrder ?? count,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(noteSections).values(row).run();
  return c.json(row, 201);
});

noteSectionsRoute.patch("/:sectionId", async (c) => {
  const user = c.get("user");
  const sectionId = c.req.param("sectionId");
  const body = UpdateNoteSectionInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(noteSections)
    .where(and(eq(noteSections.id, sectionId), eq(noteSections.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (body.notebookId) {
    const notebook = db
      .select()
      .from(notebooks)
      .where(
        and(eq(notebooks.id, body.notebookId), eq(notebooks.userId, user.id)),
      )
      .get();
    if (!notebook) return c.json({ error: "Notebook not found" }, 404);
  }
  const ts = nowIso();
  const updated = {
    ...existing,
    name: body.name ?? existing.name,
    color: body.color === undefined ? existing.color : body.color,
    sortOrder: body.sortOrder ?? existing.sortOrder,
    notebookId: body.notebookId ?? existing.notebookId,
    updatedAt: ts,
  };
  db.update(noteSections)
    .set({
      name: updated.name,
      color: updated.color,
      sortOrder: updated.sortOrder,
      notebookId: updated.notebookId,
      updatedAt: updated.updatedAt,
    })
    .where(eq(noteSections.id, sectionId))
    .run();
  return c.json(updated);
});

noteSectionsRoute.delete("/:sectionId", (c) => {
  const user = c.get("user");
  const sectionId = c.req.param("sectionId");
  const existing = db
    .select()
    .from(noteSections)
    .where(and(eq(noteSections.id, sectionId), eq(noteSections.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const siblings = db
    .select()
    .from(noteSections)
    .where(eq(noteSections.notebookId, existing.notebookId))
    .all();
  if (siblings.length <= 1) {
    return c.json({ error: "Cannot delete the last section" }, 400);
  }
  const fallback = siblings.find((s) => s.id !== sectionId)!;
  const ts = nowIso();
  const pageRows = db
    .select()
    .from(notes)
    .where(eq(notes.sectionId, sectionId))
    .all();
  for (const n of pageRows) {
    db.update(notes)
      .set({
        sectionId: fallback.id,
        notebookId: fallback.notebookId,
        updatedAt: ts,
      })
      .where(eq(notes.id, n.id))
      .run();
  }
  db.delete(noteSections).where(eq(noteSections.id, sectionId)).run();
  return c.json({ ok: true, movedToSectionId: fallback.id });
});
