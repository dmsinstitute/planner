import {
  DEFAULT_ESTIMATED_MINUTES,
  PLANNING_SNAP_MINUTES,
  isOpenTaskStatus,
} from "@dms/shared";
import { getAll, type StoreName } from "./idb";
import type { Row } from "./idb";

export type FolderRow = Row & {
  parentId: string | null;
  kind: string;
  isInbox?: boolean;
  name: string;
  sortOrder: number;
};

export type TaskRow = Row & {
  userId: string;
  projectId: string | null;
  folderId: string | null;
  parentTaskId: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: number;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  timerStartedAt: string | null;
  assigneeUserId: string | null;
  dueAt: string | null;
  earliestStart: string | null;
  reminderMinutesBefore: number | null;
  sortOrder: number;
  archived: boolean;
  completedAt: string | null;
  archivedAt: string | null;
  deletedAt: string | null;
  source: string;
  createdAt: string;
  updatedAt: string;
};

export function collectDescendantIds(
  folderId: string,
  folders: FolderRow[],
): Set<string> {
  const ids = new Set<string>([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
        ids.add(f.id);
        grew = true;
      }
    }
  }
  return ids;
}

export function wouldCreateCycle(
  folderId: string,
  nextParentId: string | null,
  folders: FolderRow[],
): boolean {
  if (!nextParentId) return false;
  if (nextParentId === folderId) return true;
  const byId = new Map(folders.map((f) => [f.id, f]));
  let cur: string | null = nextParentId;
  const seen = new Set<string>();
  while (cur) {
    if (cur === folderId) return true;
    if (seen.has(cur)) break;
    seen.add(cur);
    cur = byId.get(cur)?.parentId ?? null;
  }
  return false;
}

export function folderDepth(
  folderId: string | null,
  folders: FolderRow[],
): number {
  if (!folderId) return 0;
  const byId = new Map(folders.map((f) => [f.id, f]));
  let depth = 0;
  let current: string | null = folderId;
  const seen = new Set<string>();
  while (current) {
    if (seen.has(current)) break;
    seen.add(current);
    depth += 1;
    current = byId.get(current)?.parentId ?? null;
  }
  return depth;
}

export function blockDurationMinutes(startTime: string, endTime: string): number {
  const ms = new Date(endTime).getTime() - new Date(startTime).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round(ms / 60_000);
}

export function usedPlanningMinutesByTask(
  blocks: { taskId: string; startTime: string; endTime: string; status: string }[],
): Map<string, number> {
  const used = new Map<string, number>();
  for (const block of blocks) {
    if (block.status === "cancelled") continue;
    const mins = blockDurationMinutes(block.startTime, block.endTime);
    used.set(block.taskId, (used.get(block.taskId) ?? 0) + mins);
  }
  return used;
}

export function taskBudgetMinutes(
  estimatedMinutes: number | null | undefined,
  defaultEstimatedMinutes: number | null | undefined,
): number {
  return estimatedMinutes ?? defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES;
}

export function remainingPlanningMinutes(budget: number, used: number): number {
  return Math.max(0, budget - used);
}

export function hasSchedulableRemaining(remaining: number): boolean {
  return remaining >= PLANNING_SNAP_MINUTES;
}

export function enrichTask(
  t: TaskRow,
  children: TaskRow[],
  usedByTask: Map<string, number>,
  defaultMinutes: number,
) {
  const scheduledMinutes = usedByTask.get(t.id) ?? 0;
  const remainingMinutes = remainingPlanningMinutes(
    taskBudgetMinutes(t.estimatedMinutes, defaultMinutes),
    scheduledMinutes,
  );
  return {
    ...t,
    scheduledMinutes,
    remainingMinutes,
    ...(children.length > 0
      ? {
          subtaskProgress: {
            total: children.length,
            completed: children.filter((c) => c.status === "completed").length,
          },
        }
      : {}),
  };
}

export function isVisibleOpen(t: TaskRow): boolean {
  return !t.archived && isOpenTaskStatus(t.status) && !t.deletedAt;
}

export async function allOf<T extends Row>(store: StoreName): Promise<T[]> {
  return getAll<T>(store);
}

export function wikiTitles(content: string): string[] {
  const titles: string[] = [];
  const re = /\[\[([^\]]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const title = m[1]?.trim();
    if (title) titles.push(title);
  }
  return titles;
}
