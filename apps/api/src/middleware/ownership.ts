/**
 * Cross-account reference guard.
 *
 * Every write that names another record by id (folderId, projectId, taskId,
 * noteId, calendarId, …) must point at something the caller owns — or, for
 * projects and their tasks, something shared with them. Checked centrally for
 * all JSON bodies (and MCP tool inputs) so one forgotten check in a handler
 * cannot let a user write into another account.
 */
import type { Context, Next } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/client.js";
import {
  calendarEvents,
  calendars,
  contexts,
  flashcardDecks,
  flashcards,
  folders,
  goals,
  notebooks,
  noteSections,
  notes,
  noteTags,
  planningBlocks,
  reminders,
  tasks,
} from "../db/schema.js";
import { accessibleProjectIds, collaboratorIds } from "../lib/project-access.js";

type Checker = (userId: string, ids: string[]) => boolean;

function ownedBy(
  table:
    | typeof folders
    | typeof notes
    | typeof calendars
    | typeof calendarEvents
    | typeof flashcardDecks
    | typeof flashcards
    | typeof goals
    | typeof contexts
    | typeof notebooks
    | typeof noteSections
    | typeof noteTags
    | typeof planningBlocks
    | typeof reminders,
): Checker {
  return (userId, ids) => {
    const rows = db
      .select({ id: table.id })
      .from(table)
      .where(and(inArray(table.id, ids), eq(table.userId, userId)))
      .all();
    return new Set(rows.map((r) => r.id)).size === new Set(ids).size;
  };
}

const projectCheck: Checker = (userId, ids) => {
  const ok = accessibleProjectIds(userId);
  return ids.every((id) => ok.has(id));
};

/** Tasks the user owns, or tasks inside a project shared with them. */
const taskCheck: Checker = (userId, ids) => {
  const rows = db
    .select({ id: tasks.id, userId: tasks.userId, projectId: tasks.projectId })
    .from(tasks)
    .where(inArray(tasks.id, ids))
    .all();
  if (new Set(rows.map((r) => r.id)).size !== new Set(ids).size) return false;
  const shared = accessibleProjectIds(userId);
  return rows.every((r) => r.userId === userId || (r.projectId != null && shared.has(r.projectId)));
};

/** Field name → how to check it. Arrays (e.g. tagIds) are checked element-wise. */
const RULES: Record<string, Checker> = {
  folderId: ownedBy(folders),
  parentId: ownedBy(folders), // folders.parentId (tasks use parentTaskId)
  projectId: projectCheck,
  taskId: taskCheck,
  parentTaskId: taskCheck,
  predecessorId: taskCheck,
  successorId: taskCheck,
  noteId: ownedBy(notes),
  fromNoteId: ownedBy(notes),
  sourceNoteId: ownedBy(notes),
  targetNoteId: ownedBy(notes),
  calendarId: ownedBy(calendars),
  eventId: ownedBy(calendarEvents),
  deckId: ownedBy(flashcardDecks),
  cardId: ownedBy(flashcards),
  goalId: ownedBy(goals),
  contextId: ownedBy(contexts),
  notebookId: ownedBy(notebooks),
  sectionId: ownedBy(noteSections),
  tagId: ownedBy(noteTags),
  tagIds: ownedBy(noteTags),
  planningBlockId: ownedBy(planningBlocks),
  reminderId: ownedBy(reminders),
  assigneeUserId: (userId, ids) => {
    const ok = collaboratorIds(userId);
    return ids.every((id) => ok.has(id));
  },
};

/** Returns the first offending field, or null when every reference is allowed. */
export function findForeignReference(userId: string, input: unknown): string | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const obj = input as Record<string, unknown>;
  for (const [key, check] of Object.entries(RULES)) {
    const v = obj[key];
    if (v == null || v === "") continue;
    const ids = (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x !== "");
    if (Array.isArray(v) && ids.length !== v.length) return key;
    if (!Array.isArray(v) && typeof v !== "string") continue; // non-id values (validated by zod later)
    if (ids.length === 0) continue;
    if (ids.length > 500) return key;
    if (!check(userId, ids)) return key;
  }
  return null;
}

const WRITES = new Set(["POST", "PUT", "PATCH"]);

/** Runs after authMiddleware on /api/*. Hono caches the parsed body for the handler. */
export async function ownershipMiddleware(c: Context, next: Next) {
  if (!WRITES.has(c.req.method)) return next();
  const type = c.req.header("Content-Type") ?? "";
  if (!type.includes("application/json")) return next();
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return next(); // let the handler report malformed JSON
  }
  const user = c.get("user");
  // MCP: { name, arguments } — check the tool arguments too.
  const nested =
    body && typeof body === "object" && "arguments" in (body as object)
      ? (body as { arguments?: unknown }).arguments
      : body && typeof body === "object" && "input" in (body as object)
        ? (body as { input?: unknown }).input
        : null;
  const bad = findForeignReference(user.id, body) ?? findForeignReference(user.id, nested);
  if (bad) {
    return c.json({ error: `Not found: ${bad}`, code: "foreign_reference" }, 404);
  }
  await next();
}
