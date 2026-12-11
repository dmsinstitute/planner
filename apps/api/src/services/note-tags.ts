import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/client.js";
import { noteTagLinks, noteTags } from "../db/schema.js";
import { id, nowIso } from "../util.js";

export function listTagsForNote(userId: string, noteId: string) {
  const links = db
    .select()
    .from(noteTagLinks)
    .where(
      and(eq(noteTagLinks.userId, userId), eq(noteTagLinks.noteId, noteId)),
    )
    .all();
  if (links.length === 0) return [];
  const tagIds = links.map((l) => l.tagId);
  const tags = db
    .select()
    .from(noteTags)
    .where(and(eq(noteTags.userId, userId), inArray(noteTags.id, tagIds)))
    .all();
  const byId = new Map(tags.map((t) => [t.id, t]));
  return tagIds
    .map((tid) => byId.get(tid))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
}

export function setNoteTagIds(userId: string, noteId: string, tagIds: string[]) {
  const unique = [...new Set(tagIds)];
  const owned =
    unique.length === 0
      ? []
      : db
          .select()
          .from(noteTags)
          .where(and(eq(noteTags.userId, userId), inArray(noteTags.id, unique)))
          .all();
  const ownedIds = new Set(owned.map((t) => t.id));

  db.delete(noteTagLinks)
    .where(
      and(eq(noteTagLinks.userId, userId), eq(noteTagLinks.noteId, noteId)),
    )
    .run();

  const ts = nowIso();
  for (const tagId of unique) {
    if (!ownedIds.has(tagId)) continue;
    db.insert(noteTagLinks)
      .values({
        id: id("ntlink"),
        userId,
        noteId,
        tagId,
        createdAt: ts,
      })
      .run();
  }
}

export function addNoteTag(userId: string, noteId: string, tagId: string) {
  const tag = db
    .select()
    .from(noteTags)
    .where(and(eq(noteTags.id, tagId), eq(noteTags.userId, userId)))
    .get();
  if (!tag) return { error: "Tag not found" as const };
  const already = db
    .select()
    .from(noteTagLinks)
    .where(
      and(
        eq(noteTagLinks.userId, userId),
        eq(noteTagLinks.noteId, noteId),
        eq(noteTagLinks.tagId, tagId),
      ),
    )
    .get();
  if (already) return { link: already, tag };
  const link = {
    id: id("ntlink"),
    userId,
    noteId,
    tagId,
    createdAt: nowIso(),
  };
  db.insert(noteTagLinks).values(link).run();
  return { link, tag };
}

export function removeNoteTag(userId: string, noteId: string, tagId: string) {
  const existing = db
    .select()
    .from(noteTagLinks)
    .where(
      and(
        eq(noteTagLinks.userId, userId),
        eq(noteTagLinks.noteId, noteId),
        eq(noteTagLinks.tagId, tagId),
      ),
    )
    .get();
  if (!existing) return false;
  db.delete(noteTagLinks).where(eq(noteTagLinks.id, existing.id)).run();
  return true;
}

export function noteIdsForTag(userId: string, tagId: string): Set<string> {
  const links = db
    .select()
    .from(noteTagLinks)
    .where(
      and(eq(noteTagLinks.userId, userId), eq(noteTagLinks.tagId, tagId)),
    )
    .all();
  return new Set(links.map((l) => l.noteId));
}
