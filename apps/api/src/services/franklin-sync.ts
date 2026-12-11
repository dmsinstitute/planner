import { and, eq } from "drizzle-orm";
import type { FranklinGate, FranklinGatesSnapshot } from "@dms/shared";
import { db } from "../db/client.js";
import { projects, tasks } from "../db/schema.js";
import {
  fetchFranklinGates,
  normalizeEndpoint,
  normalizeGatesSnapshot,
} from "../providers/franklin.js";
import { id, nowIso } from "../util.js";

const VACUOUS_COPY =
  "Passed with nothing to check. Either give it something to check, or record in fab_ready_contract.accepted_vacuous_gates why it is genuinely inapplicable.";

type ProjectRow = typeof projects.$inferSelect;

function causeText(gate: FranklinGate): string | null {
  const c = gate.causes?.[0];
  if (c) return c;
  if (gate.detail) return gate.detail;
  return null;
}

function recoveryText(gate: FranklinGate): string | null {
  return gate.recovery?.[0] ?? null;
}

function mapGateToTaskFields(gate: FranklinGate, vacuous: boolean) {
  const ts = nowIso();
  if (vacuous) {
    return {
      title: gate.id,
      description: VACUOUS_COPY,
      status: "waiting" as const,
      franklinState: "blocked" as const,
      blocker: causeText(gate) ?? "vacuous:passed_with_nothing_to_check",
      nextAction:
        recoveryText(gate) ??
        "Give the gate something to check, or accept it as inapplicable in Franklin",
      acceptance: "gate reports passed with real evidence (not vacuous)",
      completedAt: null as string | null,
      closedBy: null as string | null,
      evidence: null as string | null,
      updatedAt: ts,
    };
  }
  if (gate.passed) {
    return {
      title: gate.id,
      description: gate.detail ?? "Gate reports passed",
      status: "completed" as const,
      franklinState: "done" as const,
      blocker: null as string | null,
      nextAction: null as string | null,
      acceptance: "gate reports passed",
      completedAt: ts,
      closedBy: "franklin",
      evidence: JSON.stringify({
        gateId: gate.id,
        passed: true,
        detail: gate.detail ?? null,
        at: ts,
      }),
      updatedAt: ts,
    };
  }
  return {
    title: gate.id,
    description: gate.detail ?? null,
    status: "todo" as const,
    franklinState: "open" as const,
    blocker: causeText(gate),
    nextAction: recoveryText(gate),
    acceptance: "gate reports passed",
    completedAt: null as string | null,
    closedBy: null as string | null,
    evidence: null as string | null,
    updatedAt: ts,
  };
}

export type FranklinSyncResult = {
  project: ProjectRow;
  created: number;
  updated: number;
  skipped: boolean;
  fabReady: boolean;
  vacuousCount: number;
  openCount: number;
  doneCount: number;
  blockedCount: number;
  digest: string | null;
};

export async function syncFranklinProject(opts: {
  project: ProjectRow;
  snapshot?: FranklinGatesSnapshot;
  force?: boolean;
}): Promise<FranklinSyncResult> {
  const { project, force } = opts;
  const designId = project.franklinDesignId?.trim();
  if (!designId) {
    throw new Error("Project has no franklinDesignId");
  }

  const raw =
    opts.snapshot ??
    (await fetchFranklinGates({
      endpoint: project.franklinEndpoint,
      designId,
    }));

  const snap = normalizeGatesSnapshot(raw);
  const digest = snap.digest ?? null;

  if (
    !force &&
    digest &&
    project.franklinLastDigest &&
    digest === project.franklinLastDigest
  ) {
    return {
      project,
      created: 0,
      updated: 0,
      skipped: true,
      fabReady: snap.fabReady,
      vacuousCount: snap.vacuousIds.size,
      openCount: 0,
      doneCount: 0,
      blockedCount: 0,
      digest,
    };
  }

  const ts = nowIso();
  const existing = db
    .select()
    .from(tasks)
    .where(
      and(eq(tasks.projectId, project.id), eq(tasks.source, "generated")),
    )
    .all();
  const byGate = new Map(
    existing.filter((t) => t.gateId).map((t) => [t.gateId!, t]),
  );

  let created = 0;
  let updated = 0;
  let openCount = 0;
  let doneCount = 0;
  let blockedCount = 0;

  for (const gate of snap.gates) {
    const vacuous = Boolean(gate.vacuous) || snap.vacuousIds.has(gate.id);
    const fields = mapGateToTaskFields(gate, vacuous);
    if (fields.franklinState === "open") openCount += 1;
    if (fields.franklinState === "done") doneCount += 1;
    if (fields.franklinState === "blocked") blockedCount += 1;

    const prev = byGate.get(gate.id);
    if (!prev) {
      const row = {
        id: id("task"),
        userId: project.userId,
        projectId: project.id,
        folderId: null as string | null,
        parentTaskId: null as string | null,
        title: fields.title,
        description: fields.description,
        status: fields.status,
        priority: 2,
        estimatedMinutes: null as number | null,
        actualMinutes: 0,
        timerStartedAt: null as string | null,
        assigneeUserId: null as string | null,
        dueAt: null as string | null,
        earliestStart: null as string | null,
        reminderMinutesBefore: null as number | null,
        sortOrder: 0,
        archived: false,
        completedAt: fields.completedAt,
        archivedAt: null as string | null,
        source: "generated" as const,
        gateId: gate.id,
        blocker: fields.blocker,
        nextAction: fields.nextAction,
        acceptance: fields.acceptance,
        evidence: fields.evidence,
        closedBy: fields.closedBy,
        manualOverride: false,
        manualOverrideReason: null as string | null,
        franklinState: fields.franklinState,
        createdAt: ts,
        updatedAt: fields.updatedAt,
      };
      db.insert(tasks).values(row).run();
      created += 1;
      continue;
    }

    // Preserve manual override badge; if overridden and still failing, mark stale→open fields but keep override flags
    const keepOverride = prev.manualOverride;
    db.update(tasks)
      .set({
        title: fields.title,
        description: fields.description,
        status: keepOverride && fields.franklinState !== "done"
          ? prev.status
          : fields.status,
        franklinState:
          keepOverride && fields.franklinState === "done"
            ? "done"
            : keepOverride && fields.franklinState !== "done"
              ? "stale"
              : fields.franklinState,
        blocker: fields.blocker,
        nextAction: fields.nextAction,
        acceptance: fields.acceptance,
        evidence: fields.evidence ?? prev.evidence,
        closedBy: fields.closedBy,
        completedAt: keepOverride ? prev.completedAt : fields.completedAt,
        updatedAt: ts,
      })
      .where(eq(tasks.id, prev.id))
      .run();
    updated += 1;
    byGate.delete(gate.id);
  }

  // Gates that disappeared: mark remaining generated tasks stale (do not delete)
  for (const leftover of byGate.values()) {
    db.update(tasks)
      .set({
        franklinState: "stale",
        status: leftover.status === "completed" ? "todo" : leftover.status,
        completedAt: null,
        closedBy: null,
        blocker: leftover.blocker ?? "gate_removed_from_snapshot",
        updatedAt: ts,
      })
      .where(eq(tasks.id, leftover.id))
      .run();
    updated += 1;
  }

  const acceptance =
    snap.acceptance ??
    (snap.fabReady
      ? "fab_ready = true, 0 failing, 0 vacuous"
      : `fab_ready = false · open ${openCount} · blocked ${blockedCount} · done ${doneCount}`);

  const endpoint = normalizeEndpoint(project.franklinEndpoint);
  db.update(projects)
    .set({
      franklinEndpoint: project.franklinEndpoint ?? endpoint,
      franklinLastSyncAt: ts,
      franklinLastDigest: digest,
      franklinFabReady: snap.fabReady,
      franklinAcceptance: acceptance,
      updatedAt: ts,
    })
    .where(eq(projects.id, project.id))
    .run();

  const refreshed = db
    .select()
    .from(projects)
    .where(eq(projects.id, project.id))
    .get()!;

  return {
    project: refreshed,
    created,
    updated,
    skipped: false,
    fabReady: snap.fabReady,
    vacuousCount: blockedCount,
    openCount,
    doneCount,
    blockedCount,
    digest,
  };
}

/** Project is “machine complete” only with fab_ready, zero vacuous/blocked, zero open generated. */
export function isFranklinProjectComplete(projectId: string, fabReady: boolean) {
  if (!fabReady) return false;
  const generated = db
    .select()
    .from(tasks)
    .where(
      and(eq(tasks.projectId, projectId), eq(tasks.source, "generated")),
    )
    .all()
    .filter((t) => !t.archived);
  const blocking = generated.filter(
    (t) =>
      t.franklinState === "open" ||
      t.franklinState === "blocked" ||
      t.franklinState === "stale" ||
      (t.franklinState !== "done" && t.status !== "completed"),
  );
  // Overrides never count as complete evidence
  const overriddenOpen = generated.filter(
    (t) => t.manualOverride && t.franklinState !== "done",
  );
  return blocking.length === 0 && overriddenOpen.length === 0;
}
