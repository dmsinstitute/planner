import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import {
  CreateNoteTagInputSchema,
  UpdateNoteTagInputSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import { noteTagLinks, noteTags } from "../db/schema.js";
import { id, nowIso } from "../util.js";

export const noteTagsRoute = new Hono();

noteTagsRoute.get("/", (c) => {
  const user = c.get("user");
  const rows = db
    .select()
    .from(noteTags)
    .where(eq(noteTags.userId, user.id))
    .orderBy(asc(noteTags.name))
    .all();
  return c.json(rows);
});

noteTagsRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateNoteTagInputSchema.parse(await c.req.json());
  const name = body.name.trim();
  if (!name) return c.json({ error: "name required" }, 400);

  const existing = db
    .select()
    .from(noteTags)
    .where(eq(noteTags.userId, user.id))
    .all()
    .find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (existing) return c.json(existing);

  const ts = nowIso();
  const row = {
    id: id("ntag"),
    userId: user.id,
    name,
    color: body.color ?? null,
    createdAt: ts,
  };
  db.insert(noteTags).values(row).run();
  return c.json(row, 201);
});

noteTagsRoute.patch("/:tagId", async (c) => {
  const user = c.get("user");
  const tagId = c.req.param("tagId");
  const body = UpdateNoteTagInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(noteTags)
    .where(and(eq(noteTags.id, tagId), eq(noteTags.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const updated = {
    ...existing,
    name: body.name !== undefined ? body.name.trim() : existing.name,
    color: body.color === undefined ? existing.color : body.color,
  };
  if (!updated.name) return c.json({ error: "name required" }, 400);

  db.update(noteTags)
    .set({ name: updated.name, color: updated.color })
    .where(eq(noteTags.id, tagId))
    .run();
  return c.json(updated);
});

noteTagsRoute.delete("/:tagId", (c) => {
  const user = c.get("user");
  const tagId = c.req.param("tagId");
  const existing = db
    .select()
    .from(noteTags)
    .where(and(eq(noteTags.id, tagId), eq(noteTags.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  db.delete(noteTagLinks).where(eq(noteTagLinks.tagId, tagId)).run();
  db.delete(noteTags).where(eq(noteTags.id, tagId)).run();
  return c.json({ ok: true });
});
