import { Hono } from "hono";
import { eq } from "drizzle-orm";
import {
  UiPrefsSchema,
  matchHelpSearch,
  matchSettingsSearch,
  type SearchResult,
  type UiPrefs,
} from "@dms/shared";
import { db } from "../db/client.js";
import {
  calendarEvents,
  folders,
  notes,
  planningBlocks,
  projects,
  tasks,
  users,
} from "../db/schema.js";

export const searchRoute = new Hono();

function uiPrefsForUser(userId: string): UiPrefs {
  const row = db
    .select({ uiPrefs: users.uiPrefs })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  if (!row?.uiPrefs) return {};
  try {
    const parsed = UiPrefsSchema.safeParse(JSON.parse(row.uiPrefs));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

searchRoute.get("/", (c) => {
  const user = c.get("user");
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  if (!q || q.length < 1) return c.json([] as SearchResult[]);

  const prefs = uiPrefsForUser(user.id);
  const includeCompleted = prefs.searchIncludeCompleted === true;
  const includeDeleted = prefs.searchIncludeDeleted === true;

  const results: SearchResult[] = [
    ...matchHelpSearch(q),
    ...matchSettingsSearch(q),
  ];

  for (const p of db
    .select()
    .from(projects)
    .where(eq(projects.userId, user.id))
    .all()) {
    if (
      p.name.toLowerCase().includes(q) ||
      (p.description ?? "").toLowerCase().includes(q)
    ) {
      results.push({
        type: "project",
        id: p.id,
        title: p.name,
        subtitle: p.status,
        href: `/projects/${p.id}`,
      });
    }
  }

  const taskRows = db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, user.id))
    .all();

  const taskById = new Map(taskRows.map((t) => [t.id, t]));

  for (const t of taskRows) {
    if (!includeDeleted && t.deletedAt) continue;
    if (!includeCompleted && t.status === "completed") continue;
    if (
      t.title.toLowerCase().includes(q) ||
      (t.description ?? "").toLowerCase().includes(q)
    ) {
      const bits = [t.status];
      if (t.deletedAt) bits.push("deleted");
      results.push({
        type: "task",
        id: t.id,
        title: t.title,
        subtitle: bits.join(" · "),
        href: t.deletedAt
          ? "/trash"
          : `/tasks?q=${encodeURIComponent(t.title)}`,
      });
    }
  }

  for (const n of db
    .select()
    .from(notes)
    .where(eq(notes.userId, user.id))
    .all()) {
    if (
      n.title.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q)
    ) {
      results.push({
        type: "note",
        id: n.id,
        title: n.title,
        subtitle: null,
        href: `/notes/${n.id}`,
      });
    }
  }

  for (const f of db
    .select()
    .from(folders)
    .where(eq(folders.userId, user.id))
    .all()) {
    if (f.name.toLowerCase().includes(q)) {
      results.push({
        type: "folder",
        id: f.id,
        title: f.name,
        subtitle: null,
        href: `/tasks?folderId=${f.id}`,
      });
    }
  }

  for (const e of db
    .select()
    .from(calendarEvents)
    .where(eq(calendarEvents.userId, user.id))
    .all()) {
    if (e.deletedAt) continue;
    if ((e.status ?? "").trim().toLowerCase() === "cancelled") continue;
    if (e.title.toLowerCase().includes(q)) {
      results.push({
        type: "event",
        id: e.id,
        title: e.title,
        subtitle: e.startTime,
        href: `/calendar`,
      });
    }
  }

  for (const b of db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.userId, user.id))
    .all()) {
    const task = taskById.get(b.taskId);
    if (task) {
      if (!includeDeleted && task.deletedAt) continue;
      if (!includeCompleted && task.status === "completed") continue;
    }
    const title = task?.title ?? "Planning block";
    if (title.toLowerCase().includes(q)) {
      results.push({
        type: "planning_block",
        id: b.id,
        title,
        subtitle: b.startTime,
        href: `/planner`,
      });
    }
  }

  return c.json(results.slice(0, 50));
});
