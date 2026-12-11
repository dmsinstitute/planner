import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { IconReminders, IconTasks } from "./NavIcons";
import {
  hoverQuickAddFabGesture,
  resolveQuickAddFabGesture,
  type QuickAddFabAction,
} from "../lib/quickAddFabGesture";

type Props = {
  onAddTask: () => void;
  onAddReminder: () => void;
};

function pointInRect(
  x: number,
  y: number,
  el: HTMLElement | null,
  pad = 16,
): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return (
    x >= r.left - pad &&
    x <= r.right + pad &&
    y >= r.top - pad &&
    y <= r.bottom + pad
  );
}

/** Compact-chrome + : drag up-right → task, up-left → reminder, tap → task. */
export default function QuickAddFab({ onAddTask, onAddReminder }: Props) {
  const taskRef = useRef<HTMLDivElement>(null);
  const reminderRef = useRef<HTMLDivElement>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const pointerId = useRef<number | null>(null);
  const stopListen = useRef<(() => void) | null>(null);
  const onAddTaskRef = useRef(onAddTask);
  const onAddReminderRef = useRef(onAddReminder);
  const [armed, setArmed] = useState(false);
  const [hover, setHover] = useState<QuickAddFabAction | null>(null);

  onAddTaskRef.current = onAddTask;
  onAddReminderRef.current = onAddReminder;

  const reset = useCallback(() => {
    origin.current = null;
    pointerId.current = null;
    setArmed(false);
    setHover(null);
  }, []);

  const actionAt = useCallback((x: number, y: number): QuickAddFabAction | null => {
    const start = origin.current;
    if (!start) return null;
    if (pointInRect(x, y, reminderRef.current)) return "reminder";
    if (pointInRect(x, y, taskRef.current)) return "task";
    return hoverQuickAddFabGesture(x - start.x, y - start.y);
  }, []);

  useEffect(() => {
    return () => {
      stopListen.current?.();
      origin.current = null;
      pointerId.current = null;
    };
  }, []);

  function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    stopListen.current?.();
    origin.current = { x: e.clientX, y: e.clientY };
    pointerId.current = e.pointerId;
    setArmed(true);
    setHover(null);

    const onMove = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId.current) return;
      setHover(actionAt(ev.clientX, ev.clientY));
    };
    const onUp = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId.current) return;
      const start = origin.current;
      stop();
      if (!start) {
        reset();
        return;
      }
      const fromTarget =
        pointInRect(ev.clientX, ev.clientY, reminderRef.current)
          ? "reminder"
          : pointInRect(ev.clientX, ev.clientY, taskRef.current)
            ? "task"
            : null;
      const action =
        fromTarget ??
        resolveQuickAddFabGesture(ev.clientX - start.x, ev.clientY - start.y);
      reset();
      window.setTimeout(() => {
        if (action === "task") onAddTaskRef.current();
        else if (action === "reminder") onAddReminderRef.current();
      }, 50);
    };
    const onCancel = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId.current) return;
      stop();
      reset();
    };
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      stopListen.current = null;
    };
    stopListen.current = stop;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  return (
    <>
      {armed ? (
        <div className="quick-add-fab-scrim" aria-hidden />
      ) : null}
      <div className={`quick-add-fab-wrap${armed ? " armed" : ""}`}>
        <div
          ref={reminderRef}
          className={`quick-add-fab-target quick-add-fab-target--reminder${hover === "reminder" ? " is-hot" : ""}`}
        >
          <span className="quick-add-fab-target-icon" aria-hidden>
            <IconReminders size={22} />
          </span>
          <span className="quick-add-fab-target-label">Reminder</span>
        </div>
        <div
          ref={taskRef}
          className={`quick-add-fab-target quick-add-fab-target--task${hover === "task" ? " is-hot" : ""}`}
        >
          <span className="quick-add-fab-target-icon" aria-hidden>
            <IconTasks size={22} />
          </span>
          <span className="quick-add-fab-target-label">Task</span>
        </div>
        <button
          type="button"
          className={`quick-add-fab${armed ? " is-armed" : ""}`}
          aria-label="Quick Add. Drag up and right for a task, up and left for a reminder."
          aria-expanded={armed}
          onPointerDown={onPointerDown}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onAddTask();
            }
          }}
        >
          +
        </button>
      </div>
    </>
  );
}
