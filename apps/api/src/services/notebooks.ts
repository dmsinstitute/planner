import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { notebooks, noteSections, notes } from "../db/schema.js";
import { id, nowIso } from "../util.js";

export const NOTEBOOK_COLORS = [
  "#2F6F5E",
  "#3D6B8E",
  "#C9A84A",
  "#C45C4A",
  "#5A6B7D",
  "#4A7C59",
] as const;

/** Ensure the user has at least one notebook + section (OneNote-style default). */
export function ensureDefaultNotebook(userId: string): {
  notebook: typeof notebooks.$inferSelect;
  section: typeof noteSections.$inferSelect;
} {
  const existing = db
    .select()
    .from(notebooks)
    .where(and(eq(notebooks.userId, userId), eq(notebooks.archived, false)))
    .orderBy(asc(notebooks.sortOrder), asc(notebooks.name))
    .all();

  if (existing.length > 0) {
    const notebook = existing[0]!;
    let section = db
      .select()
      .from(noteSections)
      .where(
        and(
          eq(noteSections.userId, userId),
          eq(noteSections.notebookId, notebook.id),
        ),
      )
      .orderBy(asc(noteSections.sortOrder), asc(noteSections.name))
      .get();
    if (!section) {
      const ts = nowIso();
      section = {
        id: id("nsec"),
        userId,
        notebookId: notebook.id,
        name: "Pages",
        color: null,
        sortOrder: 0,
        createdAt: ts,
        updatedAt: ts,
      };
      db.insert(noteSections).values(section).run();
    }
    return { notebook, section };
  }

  const ts = nowIso();
  const notebook = {
    id: id("nbook"),
    userId,
    name: "Personal",
    color: NOTEBOOK_COLORS[0],
    sortOrder: 0,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  const section = {
    id: id("nsec"),
    userId,
    notebookId: notebook.id,
    name: "Quick Notes",
    color: null,
    sortOrder: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(notebooks).values(notebook).run();
  db.insert(noteSections).values(section).run();

  const orphans = db
    .select()
    .from(notes)
    .where(eq(notes.userId, userId))
    .all()
    .filter((n) => !n.notebookId);
  for (const n of orphans) {
    db.update(notes)
      .set({
        notebookId: notebook.id,
        sectionId: section.id,
        updatedAt: ts,
      })
      .where(eq(notes.id, n.id))
      .run();
  }

  return { notebook, section };
}
