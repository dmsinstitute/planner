import { noteSearchText } from "@dms/shared";
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.js";
import { noteLinks, notes } from "../db/schema.js";
import { rebuildLinks } from "../services/note-links.js";
import { ensureDefaultNotebook } from "../services/notebooks.js";
import { id, nowIso } from "../util.js";

export const knowledgeRoute = new Hono();

const DefineInputSchema = z.object({
  term: z.string().min(1).max(200),
  definition: z.string().max(4000).optional(),
  folderId: z.string().nullable().optional(),
  sourceNoteId: z.string().optional(),
});

const RelateInputSchema = z.object({
  fromNoteId: z.string(),
  toTitle: z.string().min(1).max(200),
  label: z.string().max(80).optional(),
});

function definitionTemplate(term: string, definition?: string): string {
  const body = definition?.trim()
    ? definition.trim()
    : "_Add a short definition here._";
  return `# ${term}

${body}

## Related

<!-- Link more ideas with [[Other Term]] -->
`;
}

/** Aggregated wiki graph for the Knowledge Map UI. */
knowledgeRoute.get("/graph", (c) => {
  const user = c.get("user");
  const focusId = c.req.query("focus");
  const allNotes = db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, user.id), eq(notes.archived, false)))
    .all();
  const links = db
    .select()
    .from(noteLinks)
    .where(eq(noteLinks.userId, user.id))
    .all();

  const noteById = new Map(allNotes.map((n) => [n.id, n]));
  const linkedIds = new Set<string>();
  for (const l of links) {
    linkedIds.add(l.sourceNoteId);
    if (l.targetNoteId) linkedIds.add(l.targetNoteId);
  }

  // Prefer notes that participate in links; if focus set, include 1-hop neighborhood
  let nodeIds = new Set<string>(
    [...linkedIds].filter((id) => noteById.has(id)),
  );
  if (focusId && noteById.has(focusId)) {
    nodeIds.add(focusId);
    for (const l of links) {
      if (l.sourceNoteId === focusId && l.targetNoteId) nodeIds.add(l.targetNoteId);
      if (l.targetNoteId === focusId) nodeIds.add(l.sourceNoteId);
    }
  }

  // If graph is empty, show recent notes so the map isn't a blank void
  if (nodeIds.size === 0) {
    for (const n of allNotes.slice(0, 24)) nodeIds.add(n.id);
  }

  const nodes = [...nodeIds].map((nid) => {
    const n = noteById.get(nid)!;
    const blurb =
      n.contentFormat === "excalidraw"
        ? "Drawing board"
        : noteSearchText(n.content, n.contentFormat)
            .replace(/^#+\s*.*$/m, "")
            .replace(/\[\[([^\]]+)\]\]/g, "$1")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 140);
    return {
      id: n.id,
      title: n.title,
      blurb,
      contentFormat: n.contentFormat,
      updatedAt: n.updatedAt,
    };
  });

  const edges = links
    .filter(
      (l) =>
        nodeIds.has(l.sourceNoteId) &&
        (l.targetNoteId == null || nodeIds.has(l.targetNoteId)),
    )
    .map((l) => ({
      id: l.id,
      sourceNoteId: l.sourceNoteId,
      targetNoteId: l.targetNoteId,
      targetTitle: l.targetTitle,
      resolved: Boolean(l.targetNoteId),
    }));

  const unresolved = links
    .filter((l) => !l.targetNoteId)
    .map((l) => ({
      id: l.id,
      sourceNoteId: l.sourceNoteId,
      sourceTitle: noteById.get(l.sourceNoteId)?.title ?? "Note",
      targetTitle: l.targetTitle,
    }));

  return c.json({
    nodes,
    edges,
    unresolved,
    focusId: focusId && noteById.has(focusId) ? focusId : null,
    stats: {
      notes: allNotes.length,
      links: links.length,
      resolved: links.filter((l) => l.targetNoteId).length,
      unresolved: unresolved.length,
    },
  });
});

/** Create or update a definition note and optionally wiki-link from a source. */
knowledgeRoute.post("/define", async (c) => {
  const user = c.get("user");
  const body = DefineInputSchema.parse(await c.req.json());
  const term = body.term.trim().replace(/^\[\[|\]\]$/g, "");
  if (!term) return c.json({ error: "Term required" }, 400);

  const defaults = ensureDefaultNotebook(user.id);
  const existing = db
    .select()
    .from(notes)
    .where(eq(notes.userId, user.id))
    .all()
    .find((n) => n.title.toLowerCase() === term.toLowerCase());

  const ts = nowIso();
  let note = existing;
  let created = false;

  if (!note) {
    created = true;
    note = {
      id: id("note"),
      userId: user.id,
      projectId: null,
      folderId: body.folderId ?? null,
      notebookId: defaults.notebook.id,
      sectionId: defaults.section.id,
      title: term,
      content: definitionTemplate(term, body.definition),
      contentFormat: "markdown",
      color: null,
      pinned: false,
      sortOrder: 0,
      pageLevel: 0,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    };
    db.insert(notes).values(note).run();
    rebuildLinks(user.id, note.id, note.content);
  } else if (body.definition?.trim()) {
    // Append definition if the note exists but user supplied a new blurb
    const addition = `\n\n${body.definition.trim()}\n`;
    const content = note.content.includes(body.definition.trim())
      ? note.content
      : `${note.content.trimEnd()}${addition}`;
    db.update(notes)
      .set({ content, updatedAt: ts })
      .where(eq(notes.id, note.id))
      .run();
    note = { ...note, content, updatedAt: ts };
    rebuildLinks(user.id, note.id, content);
  }

  // If defining from a note, ensure [[Term]] exists there (caller usually inserts)
  if (body.sourceNoteId) {
    const source = db
      .select()
      .from(notes)
      .where(
        and(eq(notes.id, body.sourceNoteId), eq(notes.userId, user.id)),
      )
      .get();
    if (source) {
      rebuildLinks(user.id, source.id, source.content);
    }
  }

  return c.json({ note, created, wiki: `[[${note.title}]]` }, created ? 201 : 200);
});

/** Ensure a wiki link target exists (create stub) and return it. */
knowledgeRoute.post("/relate", async (c) => {
  const user = c.get("user");
  const body = RelateInputSchema.parse(await c.req.json());
  const title = body.toTitle.trim().replace(/^\[\[|\]\]$/g, "");
  const source = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, body.fromNoteId), eq(notes.userId, user.id)))
    .get();
  if (!source) return c.json({ error: "Source note not found" }, 404);

  const defaults = ensureDefaultNotebook(user.id);
  let target = db
    .select()
    .from(notes)
    .where(eq(notes.userId, user.id))
    .all()
    .find((n) => n.title.toLowerCase() === title.toLowerCase());

  const ts = nowIso();
  let created = false;
  if (!target) {
    created = true;
    target = {
      id: id("note"),
      userId: user.id,
      projectId: null,
      folderId: source.folderId,
      notebookId: defaults.notebook.id,
      sectionId: defaults.section.id,
      title,
      content: definitionTemplate(title),
      contentFormat: "markdown",
      color: null,
      pinned: false,
      sortOrder: 0,
      pageLevel: 0,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    };
    db.insert(notes).values(target).run();
    rebuildLinks(user.id, target.id, target.content);
  }

  const wiki = `[[${target.title}]]`;
  const label = body.label?.trim();
  const insertion = label ? `${label}: ${wiki}` : wiki;
  // Don't mutate source content here — editor inserts; just rebuild after client saves.
  return c.json({
    target,
    created,
    wiki,
    insertion,
  });
});

knowledgeRoute.get("/suggest", (c) => {
  const user = c.get("user");
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  let rows = db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, user.id), eq(notes.archived, false)))
    .all()
    .filter((n) => n.contentFormat !== "excalidraw");
  if (q) {
    rows = rows.filter((n) => n.title.toLowerCase().includes(q));
  }
  rows.sort((a, b) => a.title.localeCompare(b.title));
  return c.json(
    rows.slice(0, 20).map((n) => ({
      id: n.id,
      title: n.title,
    })),
  );
});
