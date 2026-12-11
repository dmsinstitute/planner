import { Hono } from "hono";
import { and, asc, desc, eq } from "drizzle-orm";
import {
  CreateNoteInputSchema,
  UpdateNoteInputSchema,
  noteSearchText,
} from "@dms/shared";
import { db } from "../db/client.js";
import { folders, noteLinks, notes, taskNoteLinks, tasks } from "../db/schema.js";
import { collectDescendantIds } from "../lib/folders.js";
import { rebuildLinks } from "../services/note-links.js";
import {
  addNoteTag,
  listTagsForNote,
  noteIdsForTag,
  removeNoteTag,
  setNoteTagIds,
} from "../services/note-tags.js";
import { id, nowIso } from "../util.js";
import { ensureDefaultNotebook } from "../services/notebooks.js";

export const notesRoute = new Hono();

function noteContentPreview(
  content: string,
  contentFormat: string,
  q?: string | null,
): string {
  // Never ship full Excalidraw JSON in list payloads.
  if (contentFormat === "excalidraw") {
    if (!q) return "";
    const needle = q.toLowerCase();
    if (!content.toLowerCase().includes(needle)) return "";
    return ""; // boards match via title; skip huge JSON snippets
  }
  // Canvas pages: preview their extracted text, never the JSON (images are data URLs).
  if (contentFormat === "canvas") content = noteSearchText(content, contentFormat);
  if (!content) return "";
  if (q) {
    const needle = q.trim().toLowerCase();
    if (needle) {
      const lower = content.toLowerCase();
      const idx = lower.indexOf(needle);
      if (idx >= 0) {
        const start = Math.max(0, idx - 24);
        const end = Math.min(content.length, idx + needle.length + 48);
        return content.slice(start, end);
      }
    }
  }
  return content.length > 160 ? content.slice(0, 160) : content;
}

notesRoute.get("/", (c) => {
  const user = c.get("user");
  ensureDefaultNotebook(user.id);
  const projectId = c.req.query("projectId");
  const folderId = c.req.query("folderId");
  const notebookId = c.req.query("notebookId");
  const sectionId = c.req.query("sectionId");
  const tagId = c.req.query("tagId");
  const q = c.req.query("q");
  const archived = c.req.query("archived");
  const pinned = c.req.query("pinned");
  const fields = c.req.query("fields");
  const includeDescendants =
    c.req.query("includeDescendants") !== "0" &&
    c.req.query("includeDescendants") !== "false";

  let rows = db
    .select()
    .from(notes)
    .where(eq(notes.userId, user.id))
    .orderBy(desc(notes.pinned), asc(notes.sortOrder), asc(notes.title))
    .all();

  if (projectId) rows = rows.filter((n) => n.projectId === projectId);
  if (folderId) {
    if (includeDescendants) {
      const allFolders = db
        .select()
        .from(folders)
        .where(eq(folders.userId, user.id))
        .all();
      const ids = collectDescendantIds(folderId, allFolders);
      rows = rows.filter((n) => n.folderId && ids.has(n.folderId));
    } else {
      rows = rows.filter((n) => n.folderId === folderId);
    }
  }
  if (notebookId) rows = rows.filter((n) => n.notebookId === notebookId);
  if (sectionId) rows = rows.filter((n) => n.sectionId === sectionId);
  if (tagId) {
    const tagged = noteIdsForTag(user.id, tagId);
    rows = rows.filter((n) => tagged.has(n.id));
  }
  if (pinned === "1" || pinned === "true") {
    rows = rows.filter((n) => n.pinned);
  }
  if (archived === "1" || archived === "true") {
    rows = rows.filter((n) => n.archived);
  } else if (archived !== "all") {
    rows = rows.filter((n) => !n.archived);
  }
  if (q) {
    const needle = q.toLowerCase();
    rows = rows.filter(
      (n) =>
        n.title.toLowerCase().includes(needle) ||
        noteSearchText(n.content, n.contentFormat)
          .toLowerCase()
          .includes(needle),
    );
  }
  // Default to summary so Notes rail / search never download board JSON.
  if (fields !== "full") {
    rows = rows.map((n) => ({
      ...n,
      content: noteContentPreview(n.content, n.contentFormat, q),
    }));
  }
  return c.json(rows);
});

notesRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateNoteInputSchema.parse(await c.req.json());
  const defaults = ensureDefaultNotebook(user.id);
  const ts = nowIso();
  const notebookId = body.notebookId ?? defaults.notebook.id;
  const sectionId = body.sectionId ?? defaults.section.id;
  const row = {
    id: id("note"),
    userId: user.id,
    projectId: body.projectId ?? null,
    folderId: body.folderId ?? null,
    notebookId,
    sectionId,
    title: body.title,
    content: body.content ?? "",
    contentFormat: body.contentFormat ?? ("markdown" as const),
    color: body.color ?? null,
    pinned: body.pinned ?? false,
    sortOrder: body.sortOrder ?? 0,
    pageLevel: body.pageLevel ?? 0,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(notes).values(row).run();
  if (body.tagIds?.length) {
    setNoteTagIds(user.id, row.id, body.tagIds);
  }
  rebuildLinks(user.id, row.id, row.content);
  return c.json(row, 201);
});

notesRoute.get("/:noteId", (c) => {
  const user = c.get("user");
  const noteId = c.req.param("noteId");
  const row = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .get();
  if (!row) return c.json({ error: "Not found" }, 404);

  const outgoing = db
    .select()
    .from(noteLinks)
    .where(eq(noteLinks.sourceNoteId, noteId))
    .all();
  const backlinks = db
    .select()
    .from(noteLinks)
    .where(eq(noteLinks.targetNoteId, noteId))
    .all();
  const relatedTaskLinks = db
    .select()
    .from(taskNoteLinks)
    .where(eq(taskNoteLinks.noteId, noteId))
    .all();
  const relatedTasks = relatedTaskLinks
    .map((link) => {
      const task = db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, link.taskId), eq(tasks.userId, user.id)))
        .get();
      return task ? { link, task } : null;
    })
    .filter(Boolean);
  const tags = listTagsForNote(user.id, noteId);

  return c.json({
    note: row,
    outgoing,
    backlinks,
    relatedTasks: relatedTaskLinks,
    relatedTaskDetails: relatedTasks,
    tags,
  });
});

notesRoute.patch("/:noteId", async (c) => {
  const user = c.get("user");
  const noteId = c.req.param("noteId");
  const body = UpdateNoteInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const ts = nowIso();
  const updated = {
    ...existing,
    title: body.title ?? existing.title,
    content: body.content === undefined ? existing.content : body.content,
    contentFormat: body.contentFormat ?? existing.contentFormat,
    projectId:
      body.projectId === undefined ? existing.projectId : body.projectId,
    folderId: body.folderId === undefined ? existing.folderId : body.folderId,
    notebookId:
      body.notebookId === undefined ? existing.notebookId : body.notebookId,
    sectionId:
      body.sectionId === undefined ? existing.sectionId : body.sectionId,
    color: body.color === undefined ? existing.color : body.color,
    pinned: body.pinned ?? existing.pinned,
    sortOrder: body.sortOrder ?? existing.sortOrder,
    pageLevel: body.pageLevel ?? existing.pageLevel,
    archived: body.archived ?? existing.archived,
    updatedAt: ts,
  };

  db.update(notes)
    .set({
      title: updated.title,
      content: updated.content,
      contentFormat: updated.contentFormat,
      projectId: updated.projectId,
      folderId: updated.folderId,
      notebookId: updated.notebookId,
      sectionId: updated.sectionId,
      color: updated.color,
      pinned: updated.pinned,
      sortOrder: updated.sortOrder,
      pageLevel: updated.pageLevel,
      archived: updated.archived,
      updatedAt: updated.updatedAt,
    })
    .where(eq(notes.id, noteId))
    .run();

  if (body.tagIds !== undefined) {
    setNoteTagIds(user.id, noteId, body.tagIds);
  }

  if (body.content !== undefined) {
    rebuildLinks(user.id, noteId, updated.content);
  }
  return c.json(updated);
});

notesRoute.post("/:noteId/tags/:tagId", (c) => {
  const user = c.get("user");
  const noteId = c.req.param("noteId");
  const tagId = c.req.param("tagId");
  const note = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .get();
  if (!note) return c.json({ error: "Not found" }, 404);
  const result = addNoteTag(user.id, noteId, tagId);
  if ("error" in result) return c.json({ error: result.error }, 404);
  return c.json(result, 201);
});

notesRoute.delete("/:noteId/tags/:tagId", (c) => {
  const user = c.get("user");
  const noteId = c.req.param("noteId");
  const tagId = c.req.param("tagId");
  const note = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .get();
  if (!note) return c.json({ error: "Not found" }, 404);
  if (!removeNoteTag(user.id, noteId, tagId)) {
    return c.json({ error: "Not found" }, 404);
  }
  return c.json({ ok: true });
});

notesRoute.post("/:noteId/link-task", async (c) => {
  const user = c.get("user");
  const noteId = c.req.param("noteId");
  const body = (await c.req.json()) as { taskId?: string };
  if (!body.taskId) return c.json({ error: "taskId required" }, 400);
  const note = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .get();
  if (!note) return c.json({ error: "Not found" }, 404);
  const task = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, body.taskId), eq(tasks.userId, user.id)))
    .get();
  if (!task) return c.json({ error: "Task not found" }, 404);
  const already = db
    .select()
    .from(taskNoteLinks)
    .where(
      and(
        eq(taskNoteLinks.noteId, noteId),
        eq(taskNoteLinks.taskId, body.taskId),
      ),
    )
    .get();
  if (already) return c.json(already);
  const ts = nowIso();
  const row = {
    id: id("tnlink"),
    userId: user.id,
    taskId: body.taskId,
    noteId,
    createdAt: ts,
  };
  db.insert(taskNoteLinks).values(row).run();
  return c.json(row, 201);
});

notesRoute.delete("/:noteId/link-task/:taskId", (c) => {
  const user = c.get("user");
  const noteId = c.req.param("noteId");
  const taskId = c.req.param("taskId");
  const existing = db
    .select()
    .from(taskNoteLinks)
    .where(
      and(
        eq(taskNoteLinks.noteId, noteId),
        eq(taskNoteLinks.taskId, taskId),
        eq(taskNoteLinks.userId, user.id),
      ),
    )
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  db.delete(taskNoteLinks).where(eq(taskNoteLinks.id, existing.id)).run();
  return c.json({ ok: true });
});

notesRoute.delete("/:noteId", (c) => {
  const user = c.get("user");
  const noteId = c.req.param("noteId");
  const existing = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  db.delete(notes).where(eq(notes.id, noteId)).run();
  return c.json({ ok: true });
});
