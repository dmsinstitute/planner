import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "../db/client.js";
import { projectMembers, projects } from "../db/schema.js";

/** People who share at least one project with the user (owners + members), plus the user. */
export function collaboratorIds(userId: string): Set<string> {
  const ids = [...accessibleProjectIds(userId)];
  const out = new Set<string>([userId]);
  if (!ids.length) return out;
  for (const p of db.select({ userId: projects.userId }).from(projects).where(inArray(projects.id, ids)).all()) {
    out.add(p.userId);
  }
  for (const m of db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(inArray(projectMembers.projectId, ids))
    .all()) {
    out.add(m.userId);
  }
  return out;
}

/** Owner + members of one project. */
export function projectParticipantIds(projectId: string): Set<string> {
  const out = new Set<string>();
  const p = db.select({ userId: projects.userId }).from(projects).where(eq(projects.id, projectId)).get();
  if (p) out.add(p.userId);
  for (const m of db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(eq(projectMembers.projectId, projectId))
    .all()) {
    out.add(m.userId);
  }
  return out;
}

/** Project ids the user owns or is a member of. */
export function accessibleProjectIds(userId: string): Set<string> {
  const owned = db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.userId, userId))
    .all()
    .map((r) => r.id);
  const memberOf = db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(eq(projectMembers.userId, userId))
    .all()
    .map((r) => r.projectId);
  return new Set([...owned, ...memberOf]);
}

/** Load a project if the user owns it or has a membership row. */
export function getAccessibleProject(userId: string, projectId: string) {
  const owned = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
    .get();
  if (owned) return owned;

  const membership = db
    .select()
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.userId, userId),
      ),
    )
    .get();
  if (!membership) return null;

  return (
    db.select().from(projects).where(eq(projects.id, projectId)).get() ?? null
  );
}

export function isProjectOwner(
  userId: string,
  project: { userId: string },
): boolean {
  return project.userId === userId;
}

/** True if user owns the project or has a project_members row. */
export function canAccessProject(userId: string, projectId: string): boolean {
  return getAccessibleProject(userId, projectId) != null;
}

/** Projects owned by user or with a membership row. */
export function listAccessibleProjects(userId: string) {
  const memberProjectIds = db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(eq(projectMembers.userId, userId))
    .all()
    .map((r) => r.projectId);

  if (memberProjectIds.length === 0) {
    return db
      .select()
      .from(projects)
      .where(eq(projects.userId, userId))
      .all();
  }

  return db
    .select()
    .from(projects)
    .where(
      or(eq(projects.userId, userId), inArray(projects.id, memberProjectIds)),
    )
    .all();
}
