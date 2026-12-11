import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { contexts } from "../db/schema.js";
import { id, nowIso } from "../util.js";

export const CONTEXT_COLORS = [
  "#2F6F5E",
  "#3D6B8E",
  "#C9A84A",
  "#C45C4A",
  "#5A6B7D",
  "#4A7C59",
] as const;

/** Ensure the user has a Personal life area (kind=personal). */
export function ensureDefaultContext(userId: string): typeof contexts.$inferSelect {
  const personal = db
    .select()
    .from(contexts)
    .where(
      and(
        eq(contexts.userId, userId),
        eq(contexts.kind, "personal"),
        eq(contexts.archived, false),
      ),
    )
    .get();

  if (personal) return personal;

  // Prefer renaming an existing non-archived "Personal" custom area if present
  const namedPersonal = db
    .select()
    .from(contexts)
    .where(and(eq(contexts.userId, userId), eq(contexts.archived, false)))
    .orderBy(asc(contexts.sortOrder), asc(contexts.name))
    .all()
    .find((c) => c.name.toLowerCase() === "personal");

  if (namedPersonal && namedPersonal.kind !== "personal") {
    const ts = nowIso();
    db.update(contexts)
      .set({ kind: "personal", updatedAt: ts })
      .where(eq(contexts.id, namedPersonal.id))
      .run();
    return { ...namedPersonal, kind: "personal", updatedAt: ts };
  }

  const ts = nowIso();
  const row = {
    id: id("ctx"),
    userId,
    name: "Personal",
    kind: "personal" as const,
    color: CONTEXT_COLORS[0],
    sortOrder: 0,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(contexts).values(row).run();
  return row;
}

/** Ensure the user has a Franklin engineering life area (kind=franklin). */
export function ensureFranklinContext(
  userId: string,
): typeof contexts.$inferSelect {
  const existing = db
    .select()
    .from(contexts)
    .where(
      and(
        eq(contexts.userId, userId),
        eq(contexts.kind, "franklin"),
        eq(contexts.archived, false),
      ),
    )
    .get();

  if (existing) return existing;

  const named = db
    .select()
    .from(contexts)
    .where(and(eq(contexts.userId, userId), eq(contexts.archived, false)))
    .orderBy(asc(contexts.sortOrder), asc(contexts.name))
    .all()
    .find((c) => c.name.toLowerCase() === "franklin");

  if (named && named.kind !== "franklin") {
    const ts = nowIso();
    db.update(contexts)
      .set({ kind: "franklin", updatedAt: ts })
      .where(eq(contexts.id, named.id))
      .run();
    return { ...named, kind: "franklin", updatedAt: ts };
  }

  const ts = nowIso();
  const row = {
    id: id("ctx"),
    userId,
    name: "Franklin",
    kind: "franklin" as const,
    color: CONTEXT_COLORS[1],
    sortOrder: 1,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(contexts).values(row).run();
  return row;
}

/** Seed Personal + Franklin life areas for a user. */
export function ensureLifeAreas(userId: string): {
  personal: typeof contexts.$inferSelect;
  franklin: typeof contexts.$inferSelect;
} {
  return {
    personal: ensureDefaultContext(userId),
    franklin: ensureFranklinContext(userId),
  };
}
