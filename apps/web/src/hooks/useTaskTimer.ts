import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Task } from "@dms/shared";
import { api } from "../api/client";
import { useModules } from "../lib/modules";
import { emitTimerChanged } from "../lib/timerEvents";

function patchTasks(
  qc: ReturnType<typeof useQueryClient>,
  updater: (task: Task) => Task,
) {
  for (const [key, data] of qc.getQueriesData<Task[]>({
    queryKey: ["tasks"],
  })) {
    if (!Array.isArray(data)) continue;
    qc.setQueryData(key, data.map(updater));
  }
}

/** Start/stop the shared task timer (same API as Tasks and Time Tracking). */
export function useTaskTimer() {
  const qc = useQueryClient();
  const timeOn = useModules().isEnabled("time");
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  async function startTimer(taskId: string) {
    if (!timeOn) return;
    setBusyTaskId(taskId);
    try {
      const updated = await api.time.start(taskId);
      patchTasks(qc, (t) => {
        if (t.id === updated.id) {
          return {
            ...t,
            timerStartedAt: updated.timerStartedAt,
            updatedAt: updated.updatedAt,
          };
        }
        if (t.timerStartedAt) return { ...t, timerStartedAt: null };
        return t;
      });
      emitTimerChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not start timer");
    } finally {
      setBusyTaskId(null);
    }
  }

  async function stopTimer(taskId: string) {
    if (!timeOn) return;
    setBusyTaskId(taskId);
    try {
      const { task } = await api.time.stop({ taskId });
      patchTasks(qc, (t) =>
        t.id === task.id
          ? {
              ...t,
              timerStartedAt: null,
              actualMinutes: task.actualMinutes,
              updatedAt: task.updatedAt,
            }
          : t,
      );
      emitTimerChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not stop timer");
    } finally {
      setBusyTaskId(null);
    }
  }

  return { timeOn, busyTaskId, startTimer, stopTimer };
}
