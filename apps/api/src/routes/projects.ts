import { UnsafeUrlError } from "../lib/safe-fetch.js";
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import {
  CreateProjectInputSchema,
  DEFAULT_FRANKLIN_ENDPOINT,
  SyncFranklinProjectInputSchema,
  UpdateProjectInputSchema,
} from "@dms/shared";
import { db } from "../db/client.js";
import { planningBlocks, projects, tasks } from "../db/schema.js";
import {
  getAccessibleProject,
  isProjectOwner,
  listAccessibleProjects,
} from "../lib/project-access.js";
import {
  isFranklinProjectComplete,
  syncFranklinProject,
} from "../services/franklin-sync.js";
import { id, nowIso } from "../util.js";

export const projectsRoute = new Hono();

projectsRoute.get("/", (c) => {
  const user = c.get("user");
  const folderId = c.req.query("folderId");
  const contextId = c.req.query("contextId");
  const archived = c.req.query("archived");
  const q = c.req.query("q");
  let rows = listAccessibleProjects(user.id).sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  if (folderId) rows = rows.filter((p) => p.folderId === folderId);
  if (contextId === "none" || contextId === "null") {
    rows = rows.filter((p) => !p.contextId);
  } else if (contextId) {
    rows = rows.filter((p) => p.contextId === contextId);
  }
  if (archived === "1" || archived === "true") {
    rows = rows.filter((p) => p.archived);
  } else if (archived !== "all") {
    rows = rows.filter((p) => !p.archived);
  }
  if (q) {
    const needle = q.toLowerCase();
    rows = rows.filter(
      (p) =>
        p.name.toLowerCase().includes(needle) ||
        (p.description ?? "").toLowerCase().includes(needle),
    );
  }

  const userTasks = db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, user.id))
    .all()
    .filter((t) => !t.archived);

  const enriched = rows.map((p) => {
    const pts = userTasks.filter((t) => t.projectId === p.id);
    const tasksTotal = pts.length;
    const tasksCompleted = pts.filter((t) => t.status === "completed").length;
    const percent =
      tasksTotal > 0 ? Math.round((100 * tasksCompleted) / tasksTotal) : 0;
    return {
      ...p,
      progress: { tasksTotal, tasksCompleted, percent },
    };
  });

  return c.json(enriched);
});

projectsRoute.post("/", async (c) => {
  const user = c.get("user");
  const body = CreateProjectInputSchema.parse(await c.req.json());
  const ts = nowIso();
  const row = {
    id: id("proj"),
    userId: user.id,
    folderId: body.folderId ?? null,
    goalId: body.goalId ?? null,
    contextId: body.contextId ?? null,
    name: body.name,
    description: body.description ?? null,
    status: body.status ?? ("active" as const),
    priority: body.priority ?? 4,
    startDate: body.startDate ?? null,
    targetDate: body.targetDate ?? null,
    shareToken: null as string | null,
    franklinDesignId: body.franklinDesignId ?? null,
    franklinEndpoint:
      body.franklinEndpoint ??
      (body.franklinDesignId ? DEFAULT_FRANKLIN_ENDPOINT : null),
    franklinLastSyncAt: null as string | null,
    franklinLastDigest: null as string | null,
    franklinFabReady: null as boolean | null,
    franklinAcceptance: null as string | null,
    archived: false,
    completedAt: null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(projects).values(row).run();
  return c.json(row, 201);
});

projectsRoute.get("/:projectId", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const row = getAccessibleProject(user.id, projectId);
  if (!row) return c.json({ error: "Not found" }, 404);
  return c.json(row);
});

projectsRoute.get("/:projectId/timeline", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const project = getAccessibleProject(user.id, projectId);
  if (!project) return c.json({ error: "Not found" }, 404);

  const projectTasks = db
    .select()
    .from(tasks)
    .where(eq(tasks.projectId, projectId))
    .all();
  const taskIds = new Set(projectTasks.map((t) => t.id));
  const blocks = db
    .select()
    .from(planningBlocks)
    .all()
    .filter((b) => taskIds.has(b.taskId))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  return c.json({
    project,
    tasks: projectTasks,
    planningBlocks: blocks,
    access: isProjectOwner(user.id, project) ? "owner" : "member",
  });
});

projectsRoute.get("/:projectId/franklin", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const project = getAccessibleProject(user.id, projectId);
  if (!project) return c.json({ error: "Not found" }, 404);
  const generated = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.source, "generated")))
    .all()
    .filter((t) => !t.archived)
    .sort((a, b) => (a.gateId ?? "").localeCompare(b.gateId ?? ""));
  const manual = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.source, "manual")))
    .all()
    .filter((t) => !t.archived);
  const fabReady = Boolean(project.franklinFabReady);
  return c.json({
    project,
    generated,
    manual,
    machineComplete: isFranklinProjectComplete(projectId, fabReady),
  });
});

projectsRoute.post("/:projectId/franklin/sync", async (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const existing = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (!existing.franklinDesignId) {
    return c.json(
      { error: "Set franklinDesignId on the project before syncing" },
      400,
    );
  }

  let body: { snapshot?: unknown; force?: boolean } = {};
  try {
    body = SyncFranklinProjectInputSchema.parse(await c.req.json());
  } catch {
    body = {};
  }

  try {
    const result = await syncFranklinProject({
      project: existing,
      snapshot: body.snapshot as any,
      force: body.force,
    });
    return c.json({
      ...result,
      machineComplete: isFranklinProjectComplete(projectId, result.fabReady),
    });
  } catch (err) {
    // A refused (internal/unsafe) endpoint is the caller's error, not an upstream failure.
    const refused = err instanceof UnsafeUrlError;
    return c.json(
      {
        error: err instanceof Error ? err.message : "Franklin sync failed",
      },
      refused ? 400 : 502,
    );
  }
});

projectsRoute.patch("/:projectId", async (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const body = UpdateProjectInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const ts = nowIso();
  let completedAt = existing.completedAt;
  if (body.status === "completed" && existing.status !== "completed") {
    completedAt = ts;
  }
  if (body.status && body.status !== "completed") {
    completedAt = null;
  }

  const updated = {
    ...existing,
    name: body.name ?? existing.name,
    description:
      body.description === undefined ? existing.description : body.description,
    folderId: body.folderId === undefined ? existing.folderId : body.folderId,
    goalId: body.goalId === undefined ? existing.goalId : body.goalId,
    contextId:
      body.contextId === undefined ? existing.contextId : body.contextId,
    status: body.status ?? existing.status,
    priority: body.priority ?? existing.priority,
    startDate: body.startDate === undefined ? existing.startDate : body.startDate,
    targetDate:
      body.targetDate === undefined ? existing.targetDate : body.targetDate,
    shareToken:
      body.shareToken === undefined ? existing.shareToken : body.shareToken,
    franklinDesignId:
      body.franklinDesignId === undefined
        ? existing.franklinDesignId
        : body.franklinDesignId,
    franklinEndpoint:
      body.franklinEndpoint === undefined
        ? existing.franklinEndpoint
        : body.franklinEndpoint,
    franklinLastSyncAt:
      body.franklinLastSyncAt === undefined
        ? existing.franklinLastSyncAt
        : body.franklinLastSyncAt,
    franklinLastDigest:
      body.franklinLastDigest === undefined
        ? existing.franklinLastDigest
        : body.franklinLastDigest,
    franklinFabReady:
      body.franklinFabReady === undefined
        ? existing.franklinFabReady
        : body.franklinFabReady,
    franklinAcceptance:
      body.franklinAcceptance === undefined
        ? existing.franklinAcceptance
        : body.franklinAcceptance,
    archived: body.archived ?? existing.archived,
    completedAt,
    updatedAt: ts,
  };

  db.update(projects)
    .set({
      name: updated.name,
      description: updated.description,
      folderId: updated.folderId,
      goalId: updated.goalId,
      contextId: updated.contextId,
      status: updated.status,
      priority: updated.priority,
      startDate: updated.startDate,
      targetDate: updated.targetDate,
      shareToken: updated.shareToken,
      franklinDesignId: updated.franklinDesignId,
      franklinEndpoint: updated.franklinEndpoint,
      franklinLastSyncAt: updated.franklinLastSyncAt,
      franklinLastDigest: updated.franklinLastDigest,
      franklinFabReady: updated.franklinFabReady,
      franklinAcceptance: updated.franklinAcceptance,
      archived: updated.archived,
      completedAt: updated.completedAt,
      updatedAt: updated.updatedAt,
    })
    .where(eq(projects.id, projectId))
    .run();

  return c.json(updated);
});

projectsRoute.post("/:projectId/archive", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const existing = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(projects)
    .set({ archived: true, status: "archived", updatedAt: ts })
    .where(eq(projects.id, projectId))
    .run();
  return c.json({ ...existing, archived: true, status: "archived", updatedAt: ts });
});

projectsRoute.post("/:projectId/complete", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const existing = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  if (existing.franklinDesignId) {
    const ok = isFranklinProjectComplete(
      projectId,
      Boolean(existing.franklinFabReady),
    );
    if (!ok) {
      return c.json(
        {
          error:
            "Franklin-linked projects cannot be marked complete until fab_ready with zero vacuous/open generated gates (manual overrides do not count).",
        },
        400,
      );
    }
  }

  const ts = nowIso();
  db.update(projects)
    .set({ status: "completed", completedAt: ts, updatedAt: ts })
    .where(eq(projects.id, projectId))
    .run();
  return c.json({
    ...existing,
    status: "completed",
    completedAt: ts,
    updatedAt: ts,
  });
});

projectsRoute.delete("/:projectId", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const existing = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  db.update(tasks)
    .set({ projectId: null, updatedAt: nowIso() })
    .where(eq(tasks.projectId, projectId))
    .run();
  db.delete(projects).where(eq(projects.id, projectId)).run();
  return c.json({ ok: true });
});
