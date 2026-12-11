import { useEffect, useMemo, useRef, useState } from "react";
import { isOpenTaskStatus, formatHms } from "@dms/shared";
import { useTasksQuery } from "../hooks/useTasks";
import {
  liveElapsedSeconds,
  useWorkMutations,
  useWorkStatus,
} from "../hooks/useWork";

type Props = {
  compact?: boolean;
  /** Suggested task to link after start (does not delay the timer). */
  defaultTaskId?: string | null;
};

export default function WorkControl({ compact = false, defaultTaskId }: Props) {
  const statusQ = useWorkStatus();
  const { start, pause, resume, stop, linkTask, busy } = useWorkMutations();
  const [now, setNow] = useState(() => Date.now());
  const [pickerOpen, setPickerOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tasksQ = useTasksQuery();

  const data = statusQ.data;
  const running = data?.status === "running";

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setPickerOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const elapsed = useMemo(() => {
    if (!data) return 0;
    return liveElapsedSeconds({
      status: data.status,
      closedSessionSeconds: data.closedSessionSeconds,
      runningStart: data.runningInterval?.startTime ?? null,
      serverNow: data.serverNow,
      nowMs: now,
    });
  }, [data, now]);

  const openTasks = (tasksQ.data ?? [])
    .filter((t) => !t.archived && isOpenTaskStatus(t.status))
    .slice(0, 16);

  async function onStart() {
    await start.mutateAsync({
      taskId: defaultTaskId ?? undefined,
    });
    setPickerOpen(true);
  }

  const state = data?.status ?? "idle";
  const label = data?.taskTitle ?? data?.note ?? "Work";

  return (
    <div
      ref={wrapRef}
      className={`work-control${compact ? " compact" : ""}${state !== "idle" ? ` is-${state}` : ""}`}
    >
      {state === "idle" ? (
        <button
          className="btn work-start-btn"
          type="button"
          disabled={busy || statusQ.isLoading}
          onClick={() => void onStart()}
        >
          ▶ Start Work
        </button>
      ) : (
        <>
          <span className="work-control-dot" aria-hidden />
          <button
            type="button"
            className="work-control-time"
            title={label}
            onClick={() => setPickerOpen((v) => !v)}
          >
            {formatHms(elapsed)}
          </button>
          {state === "running" ? (
            <button
              className="btn secondary"
              type="button"
              disabled={busy}
              onClick={() => void pause.mutateAsync()}
            >
              Pause
            </button>
          ) : (
            <button
              className="btn"
              type="button"
              disabled={busy}
              onClick={() => void resume.mutateAsync({})}
            >
              Resume
            </button>
          )}
          <button
            className="btn secondary"
            type="button"
            disabled={busy}
            onClick={() => void stop.mutateAsync()}
          >
            Stop
          </button>
        </>
      )}

      {pickerOpen && state !== "idle" && (
        <div className="work-task-picker" role="dialog" aria-label="Link a task">
          <div className="work-task-picker-head">Working on</div>
          <button
            type="button"
            className={!data?.taskId ? "on" : ""}
            onClick={() => {
              void linkTask.mutateAsync({ taskId: null });
              setPickerOpen(false);
            }}
          >
            No task
          </button>
          {openTasks.map((t) => (
            <button
              key={t.id}
              type="button"
              className={data?.taskId === t.id ? "on" : ""}
              onClick={() => {
                void linkTask.mutateAsync({ taskId: t.id });
                setPickerOpen(false);
              }}
            >
              {t.title}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              const note = window.prompt("What are you working on?", data?.note ?? "");
              if (note == null) return;
              void linkTask.mutateAsync({
                taskId: data?.taskId ?? null,
                note: note.trim() || null,
              });
              setPickerOpen(false);
            }}
          >
            Other…
          </button>
        </div>
      )}
    </div>
  );
}
