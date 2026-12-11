import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { noteLinks, notes } from "../db/schema.js";
import { id, nowIso } from "../util.js";

const WIKI_LINK_RE = /\[\[([^\]]+)\]\]/g;

export function extractWikiTitles(content: string): string[] {
  const titles = new Set<string>();
  let m: RegExpExecArray | null;
  const re = new RegExp(WIKI_LINK_RE.source, "g");
  while ((m = re.exec(content)) !== null) {
    titles.add(m[1].trim());
  }
  return [...titles];
}

/** Rebuild [[wiki]] outgoing edges for a note. */
export function rebuildLinks(
  userId: string,
  sourceNoteId: string,
  content: string,
) {
  db.delete(noteLinks).where(eq(noteLinks.sourceNoteId, sourceNoteId)).run();
  const titles = extractWikiTitles(content);
  const ts = nowIso();
  const allNotes = db
    .select()
    .from(notes)
    .where(eq(notes.userId, userId))
    .all();
  const byTitle = new Map(
    allNotes.map((n) => [n.title.toLowerCase(), n] as const),
  );

  for (const title of titles) {
    const target = byTitle.get(title.toLowerCase());
    db.insert(noteLinks)
      .values({
        id: id("nlink"),
        userId,
        sourceNoteId,
        targetNoteId: target?.id ?? null,
        targetTitle: title,
        createdAt: ts,
      })
      .run();
  }
}
