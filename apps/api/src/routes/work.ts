import { Hono } from "hono";
import { z } from "zod";
import {
  CreateManualWorkIntervalInputSchema,
  UpdateWorkGoalInputSchema,
  UpdateWorkIntervalInputSchema,
  WorkTimesheetViewSchema,
  localDateKey,
} from "@dms/shared";
import {
  buildDashboard,
  createManualInterval,
  deleteWorkInterval,
  ensureWorkGoal,
  getIntervalHistory,
  getTimesheet,
  getWorkLog,
  getWorkStatus,
  linkWorkTask,
  pauseWork,
  resumeWork,
  startWork,
  stopWork,
  updateWorkGoal,
  updateWorkInterval,
} from "../services/work.js";

export const workRoute = new Hono();

function httpError(err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message : fallback;
  const status =
    typeof err === "object" &&
    err &&
    "status" in err &&
    typeof (err as { status: unknown }).status === "number"
      ? (err as { status: number }).status
      : 400;
  return { message, status: status as 400 | 404 | 500 };
}

workRoute.get("/status", (c) => {
  const user = c.get("user");
  return c.json(getWorkStatus(user.id));
});

workRoute.get("/dashboard", (c) => {
  const user = c.get("user");
  ensureWorkGoal(user.id);
  return c.json(buildDashboard(user.id));
});

workRoute.get("/goal", (c) => {
  const user = c.get("user");
  return c.json(ensureWorkGoal(user.id));
});

workRoute.patch("/goal", async (c) => {
  const user = c.get("user");
  const body = UpdateWorkGoalInputSchema.parse(await c.req.json());
  return c.json(updateWorkGoal(user.id, body));
});

workRoute.post("/start", async (c) => {
  const user = c.get("user");
  const body = z
    .object({
      taskId: z.string().nullable().optional(),
      note: z.string().nullable().optional(),
    })
    .parse(await c.req.json().catch(() => ({})));
  try {
    return c.json(await startWork(user.id, body));
  } catch (err) {
    const { message, status } = httpError(err, "Could not start work");
    return c.json({ error: message }, status);
  }
});

workRoute.post("/pause", async (c) => {
  const user = c.get("user");
  try {
    return c.json(await pauseWork(user.id));
  } catch (err) {
    const { message, status } = httpError(err, "Could not pause");
    return c.json({ error: message }, status);
  }
});

workRoute.post("/resume", async (c) => {
  const user = c.get("user");
  const body = z
    .object({ taskId: z.string().nullable().optional() })
    .parse(await c.req.json().catch(() => ({})));
  try {
    return c.json(await resumeWork(user.id, body));
  } catch (err) {
    const { message, status } = httpError(err, "Could not resume");
    return c.json({ error: message }, status);
  }
});

workRoute.post("/stop", async (c) => {
  const user = c.get("user");
  try {
    return c.json(await stopWork(user.id));
  } catch (err) {
    const { message, status } = httpError(err, "Could not stop");
    return c.json({ error: message }, status);
  }
});

workRoute.post("/link-task", async (c) => {
  const user = c.get("user");
  const body = z
    .object({
      taskId: z.string().nullable(),
      note: z.string().nullable().optional(),
    })
    .parse(await c.req.json());
  try {
    return c.json(await linkWorkTask(user.id, body.taskId, body.note));
  } catch (err) {
    const { message, status } = httpError(err, "Could not link task");
    return c.json({ error: message }, status);
  }
});

workRoute.get("/log", (c) => {
  const user = c.get("user");
  const from = c.req.query("from") ?? localDateKey();
  const to = c.req.query("to") ?? from;
  return c.json({ days: getWorkLog(user.id, from, to) });
});

workRoute.get("/timesheet", (c) => {
  const user = c.get("user");
  const view = WorkTimesheetViewSchema.catch("week").parse(
    c.req.query("view") ?? "week",
  );
  const start = c.req.query("start") ?? undefined;
  const end = c.req.query("end") ?? undefined;
  return c.json(getTimesheet(user.id, view, start, end));
});

workRoute.post("/intervals", async (c) => {
  const user = c.get("user");
  const body = CreateManualWorkIntervalInputSchema.parse(await c.req.json());
  try {
    return c.json(await createManualInterval(user.id, body), 201);
  } catch (err) {
    const { message, status } = httpError(err, "Could not add time");
    return c.json({ error: message }, status);
  }
});

workRoute.patch("/intervals/:intervalId", async (c) => {
  const user = c.get("user");
  const intervalId = c.req.param("intervalId");
  const body = UpdateWorkIntervalInputSchema.parse(await c.req.json());
  try {
    return c.json(await updateWorkInterval(user.id, intervalId, body));
  } catch (err) {
    const { message, status } = httpError(err, "Could not update interval");
    return c.json({ error: message }, status);
  }
});

workRoute.delete("/intervals/:intervalId", async (c) => {
  const user = c.get("user");
  const intervalId = c.req.param("intervalId");
  try {
    return c.json(await deleteWorkInterval(user.id, intervalId));
  } catch (err) {
    const { message, status } = httpError(err, "Could not delete interval");
    return c.json({ error: message }, status);
  }
});

workRoute.get("/intervals/:intervalId/history", (c) => {
  const user = c.get("user");
  const intervalId = c.req.param("intervalId");
  try {
    return c.json(getIntervalHistory(user.id, intervalId));
  } catch (err) {
    const { message, status } = httpError(err, "Not found");
    return c.json({ error: message }, status);
  }
});
