import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { isOpenTaskStatus, type PlanningBlock, type TaskStatus } from "@dms/shared";
import {
  SNAP_MIN,
  HOUR_H,
  DAY_MINUTES,
  blockGeometry,
  clampMinutes,
  dateToMinutes,
  formatTimeShort,
  setDayMinutes,
  snapMinutes,
  yToMinutes,
} from "../lib/timeline";
import {
  closestTimelineShell,
  createDragAutoScroll,
  type DragAutoScrollController,
} from "../lib/dragAutoScroll";
import { DRAG_HOLD_CANCEL_PX, DRAG_HOLD_MS } from "../lib/dragHold";
import { useShowBlockTime } from "../hooks/useCalendarGridPrefs";
import { useTimeFormat } from "../hooks/useTimeFormat";
import { IconCheck } from "./NavIcons";

type DragMode = "move" | "resize" | null;

export type PlanBlockCommit = {
  startTime: string;
  endTime: string;
};

type Props = {
  block: PlanningBlock;
  title: string;
  locationLabel?: string | null;
  status?: TaskStatus;
  archived?: boolean;
  day: Date;
  interactive?: boolean;
  /** Pixels per hour (calendar zoom). */
  hourH?: number;
  /** Snap step in minutes (calendar zoom). */
  snapMin?: number;
  onCommit: (next: PlanBlockCommit) => Promise<void> | void;
  onComplete?: () => Promise<void> | void;
  accentColor?: string | null;
  /** Side-by-side column layout when overlapping other timed items. */
  columnStyle?: {
    left?: string | number;
    width?: string | number;
    right?: string | number;
  };
  onOpen?: () => void;
  /** Task timer is currently running for this block. */
  timerRunning?: boolean;
  /** Fired while moving so the parent can show a cross-day drop ghost. */
  onMovePreview?: (preview: {
    dayKey: string;
    startMin: number;
    durationMin: number;
  } | null) => void;
  /** Multi-select: whether this block is selected (Ctrl+click). */
  isSelected?: boolean;
  /** Toggle selection for this block (called on Ctrl/Cmd+click). */
  onToggleSelect?: () => void;
  /** When this block is part of a multi-selection, called to move other selected blocks by same delta. */
  onBulkMove?: (deltaMs: number) => Promise<void> | void;
};

function toDayKey(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseDayKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y!, m! - 1, d!);
  date.setHours(0, 0, 0, 0);
  return date;
}

/**
 * Scheduled planning block with pointer move / bottom-edge resize and a
 * hover complete control.
 */
export function PlanBlock({
  block,
  title,
  locationLabel,
  status,
  archived = false,
  day,
  interactive = true,
  hourH = HOUR_H,
  snapMin = SNAP_MIN,
  onCommit,
  onComplete,
  onOpen,
  onMovePreview,
  accentColor,
  columnStyle,
  timerRunning = false,
  isSelected = false,
  onToggleSelect,
  onBulkMove,
}: Props) {
  const [timeFormat] = useTimeFormat();
  const [showBlockTime] = useShowBlockTime();
  const start = new Date(block.startTime);
  const end = new Date(block.endTime);
  const durationMin = Math.max(
    snapMin,
    Math.round((end.getTime() - start.getTime()) / 60000),
  );

  const [draft, setDraft] = useState<{ start: Date; end: Date } | null>(null);
  const [busy, setBusy] = useState(false);
  const modeRef = useRef<DragMode>(null);
  const originRef = useRef({
    pointerY: 0,
    startMin: 0,
    offsetMin: 0,
  });
  const movedRef = useRef(false);
  const draftRef = useRef<{ start: Date; end: Date } | null>(null);
  const homeDayKey = toDayKey(day);
  const scrollElRef = useRef<HTMLElement | null>(null);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const applyPointerDragRef = useRef<(x: number, y: number) => void>(
    () => undefined,
  );
  const autoScrollRef = useRef<DragAutoScrollController | null>(null);

  if (!autoScrollRef.current) {
    autoScrollRef.current = createDragAutoScroll(() => scrollElRef.current, {
      onScroll: () => {
        const { x, y } = lastPointerRef.current;
        applyPointerDragRef.current(x, y);
      },
    });
  }

  const displayStart = draft?.start ?? start;
  const displayEnd = draft?.end ?? end;
  function minutesFromDay(base: Date, d: Date) {
    const baseMidnight = setDayMinutes(base, 0);
    return Math.round((d.getTime() - baseMidnight.getTime()) / 60000);
  }
  const homeStart = sameDay(displayStart, day)
    ? displayStart
    : setDayMinutes(day, clampMinutes(minutesFromDay(day, displayStart), DAY_MINUTES));
  const homeEnd = sameDay(displayEnd, day)
    ? displayEnd
    : setDayMinutes(
        day,
        clampMinutes(
          Math.max(dateToMinutes(homeStart) + snapMin, minutesFromDay(day, displayEnd)),
          DAY_MINUTES,
        ),
      );
  const { top, height } = blockGeometry(homeStart, homeEnd, hourH);
  const done =
    archived ||
    block.status === "completed" ||
    (status != null && !isOpenTaskStatus(status));
  const crossDay = draft != null && !sameDay(displayStart, day);

  function applyDraft(next: { start: Date; end: Date }) {
    draftRef.current = next;
    setDraft(next);
  }

  function columnUnderPoint(clientX: number, clientY: number) {
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const el of stack) {
      const col = (el as HTMLElement).closest?.("[data-day]") as
        | HTMLElement
        | null;
      if (col?.dataset.day) {
        return {
          dayKey: col.dataset.day,
          top: col.getBoundingClientRect().top,
        };
      }
    }
    const home = document.querySelector(
      `[data-day="${homeDayKey}"]`,
    ) as HTMLElement | null;
    return {
      dayKey: homeDayKey,
      top: home?.getBoundingClientRect().top ?? 0,
    };
  }

  function applyPointerDrag(clientX: number, clientY: number) {
    if (!modeRef.current) return;
    if (Math.abs(clientY - originRef.current.pointerY) > 3) {
      movedRef.current = true;
    }

    if (modeRef.current === "move") {
      const { dayKey, top: colTop } = columnUnderPoint(clientX, clientY);
      const y = clientY - colTop;
      let nextStart = snapMinutes(
        clampMinutes(yToMinutes(y, 1, hourH) - originRef.current.offsetMin),
        snapMin,
      );
      nextStart = clampMinutes(nextStart, DAY_MINUTES - durationMin);
      const targetDay = parseDayKey(dayKey);
      const next = {
        start: setDayMinutes(targetDay, nextStart),
        end: setDayMinutes(targetDay, nextStart + durationMin),
      };
      applyDraft(next);
      onMovePreview?.(
        dayKey === homeDayKey
          ? null
          : { dayKey, startMin: nextStart, durationMin },
      );
      return;
    }

    if (modeRef.current === "resize") {
      const col =
        scrollElRef.current?.querySelector(`[data-day="${homeDayKey}"]`) ??
        document.querySelector(`[data-day="${homeDayKey}"]`);
      if (!col) return;
      const y = clientY - col.getBoundingClientRect().top;
      const minEnd = originRef.current.startMin + snapMin;
      let nextEnd = Math.max(
        minEnd,
        snapMinutes(yToMinutes(y, 1, hourH), snapMin),
      );
      nextEnd = Math.min(nextEnd, DAY_MINUTES);
      const endDate =
        nextEnd >= DAY_MINUTES
          ? setDayMinutes(day, DAY_MINUTES)
          : setDayMinutes(day, nextEnd);
      applyDraft({
        start: setDayMinutes(day, originRef.current.startMin),
        end: endDate,
      });
    }
  }
  applyPointerDragRef.current = applyPointerDrag;

  type PendingHold = {
    mode: "move" | "resize";
    pointerId: number;
    pointerType: string;
    target: HTMLElement;
    startX: number;
    startY: number;
    origin: { pointerY: number; startMin: number; offsetMin: number };
  };

  const holdTimerRef = useRef<number | null>(null);
  const pendingHoldRef = useRef<PendingHold | null>(null);
  const [holding, setHolding] = useState(false);

  function clearHoldTimer() {
    if (holdTimerRef.current != null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }

  function cancelPendingHold() {
    clearHoldTimer();
    pendingHoldRef.current = null;
    setHolding(false);
  }

  useEffect(() => () => clearHoldTimer(), []);

  function beginArmedDrag(pending: PendingHold) {
    pendingHoldRef.current = null;
    clearHoldTimer();
    setHolding(false);
    try {
      pending.target.setPointerCapture(pending.pointerId);
    } catch {
      /* ignore */
    }
    modeRef.current = pending.mode;
    movedRef.current = false;
    originRef.current = pending.origin;
    applyDraft({ start, end });
    if (pending.pointerType === "touch" || pending.pointerType === "pen") {
      try {
        pending.target.style.touchAction = "none";
      } catch {
        /* ignore */
      }
    }
  }

  function needsHold(pointerType: string) {
    return pointerType === "touch" || pointerType === "pen";
  }

  function onPointerDownMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!interactive || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-plan-action]")) return;
    if ((e.ctrlKey || e.metaKey) && onToggleSelect) {
      e.preventDefault();
      e.stopPropagation();
      onToggleSelect();
      return;
    }
    e.stopPropagation();

    scrollElRef.current = closestTimelineShell(e.currentTarget);
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    const startMin = dateToMinutes(start);
    const colTop =
      e.currentTarget.parentElement?.getBoundingClientRect().top ?? 0;
    const origin = {
      pointerY: e.clientY,
      startMin,
      offsetMin: yToMinutes(e.clientY - colTop, 1, hourH) - startMin,
    };

    if (!needsHold(e.pointerType)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      modeRef.current = "move";
      movedRef.current = false;
      originRef.current = origin;
      applyDraft({ start, end });
      return;
    }

    // Touch/pen: wait before arming so the timeline can scroll.
    cancelPendingHold();
    const pending: PendingHold = {
      mode: "move",
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      target: e.currentTarget,
      startX: e.clientX,
      startY: e.clientY,
      origin,
    };
    pendingHoldRef.current = pending;
    setHolding(true);
    holdTimerRef.current = window.setTimeout(() => {
      if (pendingHoldRef.current !== pending) return;
      beginArmedDrag(pending);
    }, DRAG_HOLD_MS);
  }

  function onPointerDownResize(e: ReactPointerEvent<HTMLDivElement>) {
    if (!interactive || e.button !== 0) return;
    e.stopPropagation();

    scrollElRef.current = closestTimelineShell(e.currentTarget);
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    const origin = {
      pointerY: e.clientY,
      startMin: dateToMinutes(start),
      offsetMin: 0,
    };

    if (!needsHold(e.pointerType)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      modeRef.current = "resize";
      movedRef.current = false;
      originRef.current = origin;
      applyDraft({ start, end });
      return;
    }

    cancelPendingHold();
    const pending: PendingHold = {
      mode: "resize",
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      target: e.currentTarget as HTMLElement,
      startX: e.clientX,
      startY: e.clientY,
      origin,
    };
    pendingHoldRef.current = pending;
    setHolding(true);
    holdTimerRef.current = window.setTimeout(() => {
      if (pendingHoldRef.current !== pending) return;
      beginArmedDrag(pending);
    }, DRAG_HOLD_MS);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const pending = pendingHoldRef.current;
    if (pending && pending.pointerId === e.pointerId && !modeRef.current) {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      const dist = Math.hypot(
        e.clientX - pending.startX,
        e.clientY - pending.startY,
      );
      if (dist > DRAG_HOLD_CANCEL_PX) {
        cancelPendingHold();
      }
      return;
    }

    if (!modeRef.current) return;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    autoScrollRef.current?.update(e.clientY);
    applyPointerDrag(e.clientX, e.clientY);
  }

  async function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const pending = pendingHoldRef.current;
    if (pending && pending.pointerId === e.pointerId && !modeRef.current) {
      cancelPendingHold();
      if (pending.mode === "move" && onOpen) onOpen();
      return;
    }

    if (!modeRef.current) return;
    const mode = modeRef.current;
    modeRef.current = null;
    autoScrollRef.current?.stop();
    try {
      e.currentTarget.style.touchAction = "";
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    onMovePreview?.(null);

    const next = draftRef.current;
    draftRef.current = null;
    setDraft(null);

    if (!next || !movedRef.current) {
      if (mode === "move" && !movedRef.current && onOpen) onOpen();
      return;
    }

    if (
      next.start.getTime() === start.getTime() &&
      next.end.getTime() === end.getTime()
    ) {
      return;
    }

    const deltaMs = next.start.getTime() - start.getTime();
    setBusy(true);
    try {
      await onCommit({
        startTime: next.start.toISOString(),
        endTime: next.end.toISOString(),
      });
      if (isSelected && onBulkMove && deltaMs !== 0) {
        try {
          await onBulkMove(deltaMs);
        } catch {
          /* bulk errors are per-block; ignore here */
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleComplete(e: ReactMouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!onComplete || busy || done) return;
    setBusy(true);
    try {
      await onComplete();
    } finally {
      setBusy(false);
    }
  }

  const className = [
    "block",
    "plan",
    draft ? "dragging" : "",
    holding ? "holding" : "",
    done ? "done" : "",
    busy ? "busy" : "",
    crossDay ? "cross-day" : "",
    timerRunning ? "timing" : "",
    accentColor ? "has-entity-color" : "",
    isSelected ? "selected" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={className}
      style={{
        top,
        height,
        zIndex: draft ? 5 : undefined,
        ...(draft ? { left: 3, right: 3, width: undefined } : (columnStyle ?? {})),
        ...(accentColor
          ? ({ ["--entity-color" as string]: accentColor } as const)
          : {}),
      }}
      onPointerDown={interactive ? onPointerDownMove : undefined}
      onPointerMove={interactive ? onPointerMove : undefined}
      onPointerUp={interactive ? onPointerUp : undefined}
      onPointerCancel={
        interactive
          ? (e) => {
              if (pendingHoldRef.current) {
                cancelPendingHold();
                return;
              }
              void onPointerUp(e);
            }
          : undefined
      }
      onClick={(e) => {
        if (!interactive && onOpen) {
          e.stopPropagation();
          onOpen();
        }
      }}
      title={[
        title,
        locationLabel,
        `${formatTimeShort(displayStart, timeFormat)}–${formatTimeShort(displayEnd, timeFormat)}`,
      ]
        .filter(Boolean)
        .join("\n")}
    >
      <div className="block-row">
        <div className="block-body">
          <div className="block-title">{title}</div>
          {locationLabel ? (
            <div className="block-location">{locationLabel}</div>
          ) : null}
          {showBlockTime && height >= 36 ? (
            <div className="block-time">
              {formatTimeShort(displayStart, timeFormat)}–
              {formatTimeShort(displayEnd, timeFormat)}
            </div>
          ) : null}
          {timerRunning && height >= 44 ? (
            <div className="block-timer-label">Timer running</div>
          ) : null}
        </div>
        {timerRunning && (
          <span
            className="block-timer-dot"
            aria-label="Timer running"
            title="Timer running"
          />
        )}
        {(onComplete || done) && (
          <button
            type="button"
            className={`block-complete${done ? " done" : ""}`}
            data-plan-action
            aria-label={done ? "Done" : `Mark “${title}” done`}
            title={done ? "Done" : "Mark done"}
            disabled={busy || done}
            onClick={(e) => {
              if (done) return;
              void handleComplete(e);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <IconCheck size={10} />
          </button>
        )}
      </div>
      {interactive && (
        <div
          className="block-resize"
          data-plan-action
          onPointerDown={onPointerDownResize}
          title="Drag to resize"
        />
      )}
    </div>
  );
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
