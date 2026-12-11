import { useEffect, useState } from "react";
import type { Task } from "@dms/shared";
import { useTaskTimer } from "../hooks/useTaskTimer";

type Props = {
  task?: Task | null;
};

function elapsedMinutes(startedAt: string, now: number): number {
  return Math.max(1, Math.round((now - new Date(startedAt).getTime()) / 60_000));
}

/** Start/Stop control for a scheduled task (planner / calendar block detail). */
export default function TaskTimerButton({ task }: Props) {
  const { timeOn, busyTaskId, startTimer, stopTimer } = useTaskTimer();
  const [now, setNow] = useState(() => Date.now());
  const running = Boolean(task?.timerStartedAt);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running, task?.timerStartedAt]);

  if (!timeOn || !task || task.archived) return null;

  const busy = busyTaskId === task.id;
  const elapsed = task.timerStartedAt
    ? elapsedMinutes(task.timerStartedAt, now)
    : 0;
  const est = task.estimatedMinutes;

  return (
    <>
      {running ? (
        <p className="task-meta block-timer-status">
          Timer running · {elapsed}m
          {est ? ` / ${est}m est` : ""}
        </p>
      ) : null}
      <button
        className={running ? "btn secondary" : "btn"}
        type="button"
        disabled={busy}
        onClick={() =>
          void (running ? stopTimer(task.id) : startTimer(task.id))
        }
      >
        {busy ? "…" : running ? "Stop" : "Start"}
      </button>
    </>
  );
}
