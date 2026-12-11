import { Hono } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { nanoid } from "nanoid";
import { db } from "../db/client.js";
import { projectMembers, projects, tasks, users } from "../db/schema.js";
import {
  canAccessProject,
  collaboratorIds,
  getAccessibleProject,
  isProjectOwner,
  projectParticipantIds,
} from "../lib/project-access.js";
import { id, nowIso } from "../util.js";

export const collaborationRoute = new Hono();

/** People you collaborate with (share a project) — never the whole user table. */
collaborationRoute.get("/users", (c) => {
  const me = c.get("user");
  const ids = [...collaboratorIds(me.id)];
  const rows = db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(inArray(users.id, ids))
    .all();
  return c.json(rows);
});

collaborationRoute.get("/projects/:projectId/members", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const project = getAccessibleProject(user.id, projectId);
  if (!project) return c.json({ error: "Not found" }, 404);

  const members = db
    .select()
    .from(projectMembers)
    .where(eq(projectMembers.projectId, projectId))
    .all();
  const enriched = members.map((m) => {
    const u = db.select().from(users).where(eq(users.id, m.userId)).get();
    return {
      ...m,
      displayName: u?.displayName ?? "Unknown",
      email: u?.email ?? null,
    };
  });

  // Ensure owner appears even if not yet in project_members
  if (!enriched.some((m) => m.userId === project.userId)) {
    const ownerUser = db
      .select()
      .from(users)
      .where(eq(users.id, project.userId))
      .get();
    enriched.unshift({
      id: `owner:${project.userId}`,
      projectId,
      userId: project.userId,
      role: "owner",
      createdAt: project.createdAt,
      displayName: ownerUser?.displayName ?? "Owner",
      email: ownerUser?.email ?? null,
    });
  }

  const ownerView = isProjectOwner(user.id, project);
  return c.json({
    projectId,
    ownerUserId: project.userId,
    shareToken: ownerView ? (project.shareToken ?? null) : null,
    access: ownerView ? "owner" : "member",
    members: enriched,
  });
});

collaborationRoute.post("/projects/:projectId/share", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const project = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
    .get();
  if (!project) return c.json({ error: "Not found" }, 404);

  const token = project.shareToken ?? nanoid(16);
  const ts = nowIso();
  db.update(projects)
    .set({ shareToken: token, updatedAt: ts })
    .where(eq(projects.id, projectId))
    .run();

  // Ensure owner is a member
  const existingOwner = db
    .select()
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.userId, user.id),
      ),
    )
    .get();
  if (!existingOwner) {
    db.insert(projectMembers)
      .values({
        id: id("pmem"),
        projectId,
        userId: user.id,
        role: "owner",
        createdAt: ts,
      })
      .run();
  }

  return c.json({
    projectId,
    shareToken: token,
    joinPath: `/api/collaboration/join/${token}`,
  });
});

collaborationRoute.post("/projects/:projectId/unshare", (c) => {
  const user = c.get("user");
  const projectId = c.req.param("projectId");
  const project = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
    .get();
  if (!project) return c.json({ error: "Not found" }, 404);
  const ts = nowIso();
  db.update(projects)
    .set({ shareToken: null, updatedAt: ts })
    .where(eq(projects.id, projectId))
    .run();
  return c.json({ ok: true });
});

collaborationRoute.post("/join/:token", (c) => {
  const user = c.get("user");
  const token = c.req.param("token");
  const project = db
    .select()
    .from(projects)
    .where(eq(projects.shareToken, token))
    .get();
  if (!project || !project.shareToken) {
    return c.json({ error: "Invalid share token" }, 404);
  }

  const existing = db
    .select()
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, project.id),
        eq(projectMembers.userId, user.id),
      ),
    )
    .get();
  if (existing) {
    return c.json({ project, member: existing, alreadyJoined: true });
  }

  const member = {
    id: id("pmem"),
    projectId: project.id,
    userId: user.id,
    role: project.userId === user.id ? "owner" : "member",
    createdAt: nowIso(),
  };
  db.insert(projectMembers).values(member).run();
  return c.json({ project, member }, 201);
});

collaborationRoute.patch("/tasks/:taskId/assignee", async (c) => {
  const user = c.get("user");
  const taskId = c.req.param("taskId");
  const body = z
    .object({ assigneeUserId: z.string().nullable() })
    .parse(await c.req.json());

  const task = db.select().from(tasks).where(eq(tasks.id, taskId)).get();
  if (!task) return c.json({ error: "Not found" }, 404);

  const canEdit =
    task.userId === user.id ||
    (task.projectId != null && canAccessProject(user.id, task.projectId));
  if (!canEdit) return c.json({ error: "Not found" }, 404);

  if (body.assigneeUserId) {
    // Only yourself, or someone on this task's project.
    const allowed =
      body.assigneeUserId === user.id ||
      (task.projectId != null && projectParticipantIds(task.projectId).has(body.assigneeUserId));
    if (!allowed) return c.json({ error: "Assignee not found" }, 400);
  }

  const ts = nowIso();
  db.update(tasks)
    .set({ assigneeUserId: body.assigneeUserId, updatedAt: ts })
    .where(eq(tasks.id, taskId))
    .run();

  return c.json({ ...task, assigneeUserId: body.assigneeUserId, updatedAt: ts });
});
