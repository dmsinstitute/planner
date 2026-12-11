import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UpdateWorkGoalInput, UpdateWorkIntervalInput } from "@dms/shared";
import { api } from "../api/client";
import { emitWorkChanged } from "../lib/timerEvents";

export const workKeys = {
  status: ["work", "status"] as const,
  dashboard: ["work", "dashboard"] as const,
  goal: ["work", "goal"] as const,
  log: (from: string, to: string) => ["work", "log", from, to] as const,
  timesheet: (view: string, start?: string, end?: string) =>
    ["work", "timesheet", view, start ?? "", end ?? ""] as const,
};

function invalidateWork(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["work"] });
  void qc.invalidateQueries({ queryKey: ["events"] });
  void qc.invalidateQueries({ queryKey: ["calendars"] });
  void qc.invalidateQueries({ queryKey: ["tasks"] });
  emitWorkChanged();
}

export function useWorkStatus() {
  return useQuery({
    queryKey: workKeys.status,
    queryFn: () => api.work.status(),
    refetchInterval: (q) =>
      q.state.data?.status === "running" ? 10_000 : 30_000,
  });
}

export function useWorkDashboard() {
  return useQuery({
    queryKey: workKeys.dashboard,
    queryFn: () => api.work.dashboard(),
    refetchInterval: 15_000,
  });
}

export function useWorkGoal() {
  return useQuery({
    queryKey: workKeys.goal,
    queryFn: () => api.work.goal(),
  });
}

export function useWorkLog(from: string, to: string) {
  return useQuery({
    queryKey: workKeys.log(from, to),
    queryFn: () => api.work.log(from, to),
  });
}

export function useWorkTimesheet(
  view: "day" | "week" | "pay_period" | "custom",
  start?: string,
  end?: string,
) {
  return useQuery({
    queryKey: workKeys.timesheet(view, start, end),
    queryFn: () => api.work.timesheet({ view, start, end }),
  });
}

export function useWorkMutations() {
  const qc = useQueryClient();
  const onSuccess = () => invalidateWork(qc);

  const start = useMutation({
    mutationFn: (body?: { taskId?: string | null; note?: string | null }) =>
      api.work.start(body),
    onSuccess,
  });
  const pause = useMutation({
    mutationFn: () => api.work.pause(),
    onSuccess,
  });
  const resume = useMutation({
    mutationFn: (body?: { taskId?: string | null }) => api.work.resume(body),
    onSuccess,
  });
  const stop = useMutation({
    mutationFn: () => api.work.stop(),
    onSuccess,
  });
  const linkTask = useMutation({
    mutationFn: (args: { taskId: string | null; note?: string | null }) =>
      api.work.linkTask(args.taskId, args.note),
    onSuccess,
  });
  const updateGoal = useMutation({
    mutationFn: (body: UpdateWorkGoalInput) => api.work.updateGoal(body),
    onSuccess,
  });
  const addInterval = useMutation({
    mutationFn: (body: {
      startTime: string;
      endTime: string;
      taskId?: string | null;
      note?: string | null;
    }) => api.work.addInterval(body),
    onSuccess,
  });
  const updateInterval = useMutation({
    mutationFn: (args: { id: string; body: UpdateWorkIntervalInput }) =>
      api.work.updateInterval(args.id, args.body),
    onSuccess,
  });
  const removeInterval = useMutation({
    mutationFn: (id: string) => api.work.removeInterval(id),
    onSuccess,
  });

  return {
    start,
    pause,
    resume,
    stop,
    linkTask,
    updateGoal,
    addInterval,
    updateInterval,
    removeInterval,
    busy:
      start.isPending ||
      pause.isPending ||
      resume.isPending ||
      stop.isPending ||
      linkTask.isPending ||
      addInterval.isPending ||
      updateInterval.isPending ||
      removeInterval.isPending,
  };
}

export function liveElapsedSeconds(args: {
  status: "idle" | "running" | "paused";
  closedSessionSeconds: number;
  runningStart: string | null;
  serverNow: string;
  nowMs: number;
}): number {
  const skew = args.nowMs - new Date(args.serverNow).getTime();
  const now = args.nowMs - (Number.isFinite(skew) ? skew : 0);
  const running =
    args.status === "running" && args.runningStart
      ? Math.max(
          0,
          Math.floor((now - new Date(args.runningStart).getTime()) / 1000),
        )
      : 0;
  return args.closedSessionSeconds + running;
}
