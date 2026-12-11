import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.js";
import { taskDependencies, tasks } from "../db/schema.js";
import { id, nowIso } from "../util.js";

export const dependenciesRoute = new Hono();

const CreateDependencySchema = z.object({
  predecessorId: z.string().min(1),
  successorId: z.string().min(1),
});

dependenciesRoute.get("/", (c) => {
  const user = c.get("user");
  const projectId = c.req.query("projectId");

  let rows = db
    .select()
    .from(taskDependencies)
    .where(eq(taskDependencies.userId, user.id))
    .all();

  if (projectId) {
    const projectTasks = db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.userId, user.id), eq(tasks.projectId, projectId)))
      .all();
    const ids = new Set(projectTasks.map((t) => t.id));
    rows = rows.filter(
      (r) => ids.has(r.predecessorId) && ids.has(r.successorId),
    );
  }

  return c.json(rows);
});

dependenciesRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateDependencySchema.parse(await c.req.json());

  if (body.predecessorId === body.successorId) {
    return c.json({ error: "Self-loop dependencies are not allowed" }, 400);
  }

  const pred = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, body.predecessorId), eq(tasks.userId, user.id)))
    .get();
  const succ = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, body.successorId), eq(tasks.userId, user.id)))
    .get();

  if (!pred || !succ) {
    return c.json({ error: "Both tasks must belong to you" }, 404);
  }

  const existing = db
    .select()
    .from(taskDependencies)
    .where(
      and(
        eq(taskDependencies.userId, user.id),
        eq(taskDependencies.predecessorId, body.predecessorId),
        eq(taskDependencies.successorId, body.successorId),
      ),
    )
    .get();
  if (existing) return c.json(existing);

  const row = {
    id: id("tdep"),
    userId: user.id,
    predecessorId: body.predecessorId,
    successorId: body.successorId,
    createdAt: nowIso(),
  };
  db.insert(taskDependencies).values(row).run();
  return c.json(row, 201);
});

dependenciesRoute.delete("/:id", (c) => {
  const user = c.get("user");
  const depId = c.req.param("id");
  const existing = db
    .select()
    .from(taskDependencies)
    .where(
      and(
        eq(taskDependencies.id, depId),
        eq(taskDependencies.userId, user.id),
      ),
    )
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  db.delete(taskDependencies)
    .where(eq(taskDependencies.id, depId))
    .run();
  return c.json({ ok: true });
});
