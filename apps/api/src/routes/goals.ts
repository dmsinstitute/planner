import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import {
  CreateGoalInputSchema,
  UpdateGoalInputSchema,
  type GoalProgress,
} from "@dms/shared";
import { db } from "../db/client.js";
import { goals, projects, tasks } from "../db/schema.js";
import { id, nowIso } from "../util.js";

export const goalsRoute = new Hono();

function goalProgress(userId: string, goalId: string): GoalProgress {
  const linked = db
    .select()
    .from(projects)
    .where(and(eq(projects.userId, userId), eq(projects.goalId, goalId)))
    .all()
    .filter((p) => !p.archived);

  const projectIds = new Set(linked.map((p) => p.id));
  const projectCount = linked.length;
  const projectsCompleted = linked.filter(
    (p) => p.status === "completed",
  ).length;

  const relatedTasks = db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, userId))
    .all()
    .filter((t) => !t.archived && t.projectId && projectIds.has(t.projectId));

  const tasksTotal = relatedTasks.length;
  const tasksCompleted = relatedTasks.filter(
    (t) => t.status === "completed",
  ).length;

  let progress = 0;
  if (tasksTotal > 0) {
    progress = tasksCompleted / tasksTotal;
  } else if (projectCount > 0) {
    progress = projectsCompleted / projectCount;
  }

  return {
    goalId,
    projectCount,
    projectsCompleted,
    tasksTotal,
    tasksCompleted,
    progress,
  };
}

goalsRoute.get("/", (c) => {
  const user = c.get("user");
  const archived = c.req.query("archived");
  const contextId = c.req.query("contextId");
  let rows = db
    .select()
    .from(goals)
    .where(eq(goals.userId, user.id))
    .orderBy(asc(goals.name))
    .all();
  if (archived === "1" || archived === "true") {
    rows = rows.filter((g) => g.archived);
  } else if (archived !== "all") {
    rows = rows.filter((g) => !g.archived);
  }
  if (contextId === "none" || contextId === "null") {
    rows = rows.filter((g) => !g.contextId);
  } else if (contextId) {
    rows = rows.filter((g) => g.contextId === contextId);
  }
  return c.json(
    rows.map((g) => ({
      ...g,
      progress: goalProgress(user.id, g.id),
    })),
  );
});

goalsRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateGoalInputSchema.parse(await c.req.json());
  const ts = nowIso();
  const row = {
    id: id("goal"),
    userId: user.id,
    contextId: body.contextId ?? null,
    name: body.name,
    description: body.description ?? null,
    status: body.status ?? ("active" as const),
    targetDate: body.targetDate ?? null,
    archived: false,
    completedAt: null as string | null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(goals).values(row).run();
  return c.json(
    { ...row, progress: goalProgress(user.id, row.id) },
    201,
  );
});

goalsRoute.get("/:goalId", (c) => {
  const user = c.get("user");
  const goalId = c.req.param("goalId");
  const row = db
    .select()
    .from(goals)
    .where(and(eq(goals.id, goalId), eq(goals.userId, user.id)))
    .get();
  if (!row) return c.json({ error: "Not found" }, 404);
  const linked = db
    .select()
    .from(projects)
    .where(and(eq(projects.userId, user.id), eq(projects.goalId, goalId)))
    .all();
  return c.json({
    ...row,
    projects: linked,
    progress: goalProgress(user.id, goalId),
  });
});

goalsRoute.patch("/:goalId", async (c) => {
  const user = c.get("user");
  const goalId = c.req.param("goalId");
  const body = UpdateGoalInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(goals)
    .where(and(eq(goals.id, goalId), eq(goals.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const ts = nowIso();
  let completedAt = existing.completedAt;
  const status = body.status ?? existing.status;
  if (status === "completed" && existing.status !== "completed") {
    completedAt = ts;
  }
  if (status !== "completed") completedAt = null;

  const updated = {
    ...existing,
    name: body.name ?? existing.name,
    description:
      body.description === undefined ? existing.description : body.description,
    contextId:
      body.contextId === undefined ? existing.contextId : body.contextId,
    status,
    targetDate:
      body.targetDate === undefined ? existing.targetDate : body.targetDate,
    archived: body.archived ?? existing.archived,
    completedAt,
    updatedAt: ts,
  };
  db.update(goals)
    .set({
      name: updated.name,
      description: updated.description,
      contextId: updated.contextId,
      status: updated.status,
      targetDate: updated.targetDate,
      archived: updated.archived,
      completedAt: updated.completedAt,
      updatedAt: updated.updatedAt,
    })
    .where(eq(goals.id, goalId))
    .run();
  return c.json({
    ...updated,
    progress: goalProgress(user.id, goalId),
  });
});

goalsRoute.delete("/:goalId", (c) => {
  const user = c.get("user");
  const goalId = c.req.param("goalId");
  const existing = db
    .select()
    .from(goals)
    .where(and(eq(goals.id, goalId), eq(goals.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(projects)
    .set({ goalId: null, updatedAt: ts })
    .where(eq(projects.goalId, goalId))
    .run();
  db.delete(goals).where(eq(goals.id, goalId)).run();
  return c.json({ ok: true });
});
