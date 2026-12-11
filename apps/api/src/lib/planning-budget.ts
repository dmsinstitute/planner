import {
  DEFAULT_ESTIMATED_MINUTES,
  PLANNING_SNAP_MINUTES,
} from "@dms/shared";

export type PlanningBlockLike = {
  taskId: string;
  startTime: string;
  endTime: string;
  status: string;
};

export function blockDurationMinutes(startTime: string, endTime: string): number {
  const ms = new Date(endTime).getTime() - new Date(startTime).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round(ms / 60_000);
}

export function usedPlanningMinutesByTask(
  blocks: PlanningBlockLike[],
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

export function shouldCompleteTaskAfterSegment(opts: {
  remainingMinutes: number;
  otherScheduledCount: number;
}): boolean {
  return opts.remainingMinutes <= 0 && opts.otherScheduledCount === 0;
}
