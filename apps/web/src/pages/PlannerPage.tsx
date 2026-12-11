import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  isOpenTaskStatus,
  type CalendarEvent,
  type PlanningBlock,
  type Reminder,
  type Task,
} from "@dms/shared";
import { PlanBlock } from "../components/PlanBlock";
import TaskTimerButton from "../components/TaskTimerButton";
import MiniCalendarPopover from "../components/MiniCalendarPopover";
import NowLine from "../components/NowLine";
import AllDayLane from "../components/AllDayLane";
import { useCalendarsQuery } from "../hooks/useCalendars";
import { useEventsQuery } from "../hooks/useEvents";
import {
  useCompletePlanningBlockMutation,
  useCreatePlanningBlockMutation,
  usePlanningBlocksQuery,
  useRemovePlanningBlockMutation,
  useUpdatePlanningBlockMutation,
} from "../hooks/usePlanningBlocks";
import { useRemindersQuery } from "../hooks/useReminders";
import { reminderIsCurrentOrFuture } from "../lib/reminderWhen";
import { useTasksQuery } from "../hooks/useTasks";
import { useFoldersQuery } from "../hooks/useFolders";
import { useProjectsQuery } from "../hooks/useProjects";
import {
  resolveTaskAccentColor,
  taskLocationPathLabel,
  useEntityTaskColors,
  useShowTaskLocationPath,
} from "../hooks/useEntityTaskColors";
import { useCompactUi, usePhoneUi } from "../hooks/useCompactUi";
import { useDefaultEstimatedMinutes } from "../hooks/useSettings";
import {
  useScrollTimelineToHour,
  useTimelineScrollHour,
} from "../hooks/useTimelineScrollHour";
import {
  tickMinFromMinorPerHour,
  useCalendarMinorPerHour,
} from "../hooks/useCalendarGridPrefs";
import {
  eventMeetingUrl,
  eventTooltip,
  plainEventText,
  shouldShowMeetingUrlText,
} from "../lib/calendarEventUi";
import { formatDueDate } from "../lib/dates";
import { reminderSubject } from "../lib/reminderSubject";
import { COMPACT_MAX_WIDTH } from "../lib/platform";
import { createDragAutoScroll } from "../lib/dragAutoScroll";
import { DRAG_HOLD_CANCEL_PX, DRAG_HOLD_MS } from "../lib/dragHold";
import {
  gutterWidth,
  HOUR_H,
  SNAP_MIN,
  addDays,
  blockGeometry,
  formatTickLabel,
  formatTimeShort,
  layoutTimedColumns,
  minutesToY,
  sameDay,
  coversLocalDay,
  setDayMinutes,
  startOfWeek,
  timedColumnStyle,
  timedEventLayoutId,
  timedPlanLayoutId,
  yToMinutes,
  type TimedLayoutItem,
} from "../lib/timeline";
import { useTimeFormat } from "../hooks/useTimeFormat";
import { useAutoGoogleSync } from "../hooks/useGoogleSync";

function formatMinutesCompact(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

type DropPreview = {
  dayKey: string;
  startMin: number;
  durationMin: number;
  label?: string;
};

type PlanSpan = "day" | "week";

function dayKey(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function PlannerPage() {
  const compact = useCompactUi();
  const phone = usePhoneUi();
  const [span, setSpan] = useState<PlanSpan>(() =>
    typeof window !== "undefined" && window.innerWidth <= COMPACT_MAX_WIDTH
      ? "day"
      : "week",
  );
  const [anchor, setAnchor] = useState(() => new Date());
  const [selected, setSelected] = useState<PlanningBlock | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(
    null,
  );
  const [dropPreview, setDropPreview] = useState<DropPreview | null>(null);
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const defaultEstimatedMinutes = useDefaultEstimatedMinutes();
  const timelineScrollHour = useTimelineScrollHour();
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const dragTaskRef = useRef<{
    id: string;
    title: string;
    estimatedMinutes: number;
  } | null>(null);
  const lastScheduleDragRef = useRef<{
    clientY: number;
    dayKey: string;
    taskId: string | null;
  } | null>(null);
  const previewFromClientRef = useRef<
    (clientY: number, dayAttr: string, taskId: string | null) => void
  >(() => undefined);
  const scheduleAutoScrollRef = useRef<ReturnType<
    typeof createDragAutoScroll
  > | null>(null);
  if (!scheduleAutoScrollRef.current) {
    scheduleAutoScrollRef.current = createDragAutoScroll(
      () => timelineScrollRef.current,
      {
        onScroll: () => {
          const last = lastScheduleDragRef.current;
          if (!last) return;
          previewFromClientRef.current(
            last.clientY,
            last.dayKey,
            last.taskId,
          );
        },
      },
    );
  }
  const scheduleAutoScroll = scheduleAutoScrollRef.current!;

  useEffect(() => {
    if (phone) setSpan("day");
    else if (!compact) setSpan("week");
  }, [phone, compact]);

  function resolveTaskDuration(
    task:
      | Pick<Task, "estimatedMinutes" | "remainingMinutes">
      | null
      | undefined,
  ) {
    if (task?.remainingMinutes != null) {
      return Math.max(SNAP_MIN, task.remainingMinutes);
    }
    return Math.max(
      SNAP_MIN,
      task?.estimatedMinutes ?? defaultEstimatedMinutes,
    );
  }

  function findTask(taskId: string | null | undefined): Task | null {
    if (!taskId) return null;
    return (
      unscheduled.find((t) => t.id === taskId) ??
      allTasks.find((t) => t.id === taskId) ??
      null
    );
  }

  const weekStart = useMemo(() => startOfWeek(anchor), [anchor]);
  const visibleDays = useMemo(() => {
    if (span === "day") {
      const d = new Date(anchor);
      d.setHours(0, 0, 0, 0);
      return [d];
    }
    return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  }, [span, anchor, weekStart]);

  const range = useMemo(() => {
    if (span === "day") {
      const start = new Date(anchor);
      start.setHours(0, 0, 0, 0);
      const end = new Date(anchor);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }
    const end = addDays(weekStart, 7);
    end.setMilliseconds(-1);
    return { start: weekStart, end };
  }, [span, anchor, weekStart]);

  const rangeParams = useMemo(
    () => ({
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    }),
    [range],
  );

  const unscheduledQuery = useTasksQuery({ list: "unscheduled" });
  const allTasksQuery = useTasksQuery();
  const blocksQuery = usePlanningBlocksQuery(rangeParams);
  const eventsQuery = useEventsQuery(rangeParams);
  const calendarsQuery = useCalendarsQuery();
  const remindersQuery = useRemindersQuery();
  useAutoGoogleSync(calendarsQuery.isFetched);

  const createBlock = useCreatePlanningBlockMutation();
  const updateBlock = useUpdatePlanningBlockMutation();
  const completeBlockMut = useCompletePlanningBlockMutation();
  const removeBlock = useRemovePlanningBlockMutation();

  const unscheduled = unscheduledQuery.data ?? [];
  const allTasks = allTasksQuery.data ?? [];
  const blocks = blocksQuery.data ?? [];
  const events = eventsQuery.data ?? [];
  const calendars = calendarsQuery.data ?? [];
  const reminders = remindersQuery.data ?? [];
  const upcomingReminders = useMemo(
    () => reminders.filter((r) => reminderIsCurrentOrFuture(r)),
    [reminders],
  );

  const taskMap = useMemo(
    () => Object.fromEntries(allTasks.map((t) => [t.id, t])),
    [allTasks],
  );

  const planningCalIds = useMemo(
    () => new Set(calendars.filter((c) => c.isPlanning).map((c) => c.id)),
    [calendars],
  );
  const planningCal =
    calendars.find((c) => c.isPlanning) ?? calendars[0] ?? null;
  const calendarEvents = useMemo(
    () => events.filter((ev) => !planningCalIds.has(ev.calendarId)),
    [events, planningCalIds],
  );
  const blockExternalIds = useMemo(
    () =>
      new Set(
        blocks
          .map((b) => b.externalEventId)
          .filter((id): id is string => Boolean(id)),
      ),
    [blocks],
  );
  const visibleEvents = useMemo(
    () =>
      calendarEvents.filter(
        (ev) =>
          !ev.externalEventId || !blockExternalIds.has(ev.externalEventId),
      ),
    [calendarEvents, blockExternalIds],
  );

  async function scheduleTask(
    task: Task,
    day: Date,
    hour: number,
    minute = 0,
  ) {
    if (!planningCal) return;
    const duration = resolveTaskDuration(task);
    const start = new Date(day);
    start.setHours(hour, minute, 0, 0);
    const end = new Date(start);
    end.setMinutes(end.getMinutes() + duration);
    await createBlock.mutateAsync({
      taskId: task.id,
      calendarId: planningCal.id,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      reminderMinutesBefore: task.reminderMinutesBefore ?? 15,
    });
  }

  function rememberDragTask(task: Task) {
    dragTaskRef.current = {
      id: task.id,
      title: task.title,
      estimatedMinutes: resolveTaskDuration(task),
    };
    setDraggingTaskId(task.id);
  }

  function onDragStart(e: DragEvent, task: Task) {
    e.dataTransfer.setData("application/x-dms-task", task.id);
    e.dataTransfer.effectAllowed = "copy";
    rememberDragTask(task);
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    ghost.textContent = task.title;
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, 12, 12);
    requestAnimationFrame(() => ghost.remove());
  }

  function onDragEnd() {
    dragTaskRef.current = null;
    setDraggingTaskId(null);
    setDropPreview(null);
    lastScheduleDragRef.current = null;
    scheduleAutoScroll.stop();
  }

  const touchDrag = useRef<{
    taskId: string;
    ghost: HTMLDivElement | null;
    pointerId: number;
    startX: number;
    startY: number;
    activated: boolean;
    holdReady: boolean;
    target: HTMLElement;
  } | null>(null);
  const touchHoldTimerRef = useRef<number | null>(null);

  function clearTouchHoldTimer() {
    if (touchHoldTimerRef.current != null) {
      window.clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }
  }

  function clearTouchDrag() {
    clearTouchHoldTimer();
    const cur = touchDrag.current;
    if (cur?.ghost) cur.ghost.remove();
    if (cur) {
      try {
        cur.target.style.touchAction = "";
      } catch {
        /* ignore */
      }
    }
    touchDrag.current = null;
    dragTaskRef.current = null;
    setDraggingTaskId(null);
    setDropPreview(null);
    lastScheduleDragRef.current = null;
    scheduleAutoScroll.stop();
  }

  function activateTouchDrag(
    cur: NonNullable<typeof touchDrag.current>,
    clientX: number,
    clientY: number,
  ) {
    if (cur.activated) return;
    const task = findTask(cur.taskId);
    if (task) {
      rememberDragTask(task);
    } else {
      dragTaskRef.current = {
        id: cur.taskId,
        title: "Task",
        estimatedMinutes: defaultEstimatedMinutes,
      };
      setDraggingTaskId(cur.taskId);
    }
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost planner-touch-ghost";
    ghost.textContent = task?.title ?? dragTaskRef.current?.title ?? "Task";
    ghost.style.left = `${clientX + 8}px`;
    ghost.style.top = `${clientY + 8}px`;
    document.body.appendChild(ghost);
    cur.ghost = ghost;
    cur.activated = true;
    cur.holdReady = true;
    setDraggingTaskId(cur.taskId);
    try {
      cur.target.style.touchAction = "none";
      cur.target.setPointerCapture(cur.pointerId);
    } catch {
      /* ignore */
    }
  }

  function onTaskPointerDown(e: ReactPointerEvent, task: Task) {
    if (!phone) return;
    if (e.button !== 0) return;
    clearTouchHoldTimer();
    touchDrag.current = {
      taskId: task.id,
      ghost: null,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      activated: false,
      holdReady: false,
      target: e.currentTarget as HTMLElement,
    };
    const pending = touchDrag.current;
    touchHoldTimerRef.current = window.setTimeout(() => {
      if (touchDrag.current !== pending || pending.activated) return;
      pending.holdReady = true;
      activateTouchDrag(pending, pending.startX, pending.startY);
    }, DRAG_HOLD_MS);
  }

  function onTaskPointerMove(e: ReactPointerEvent) {
    const cur = touchDrag.current;
    if (!cur || cur.pointerId !== e.pointerId) return;

    if (!cur.activated) {
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      if (!cur.holdReady && dist > DRAG_HOLD_CANCEL_PX) {
        clearTouchDrag();
        return;
      }
      if (!cur.holdReady) return;
      activateTouchDrag(cur, e.clientX, e.clientY);
      e.preventDefault();
    }

    if (cur.ghost) {
      cur.ghost.style.left = `${e.clientX + 8}px`;
      cur.ghost.style.top = `${e.clientY + 8}px`;
    }

    scheduleAutoScroll.update(e.clientY);

    const el = document.elementFromPoint(e.clientX, e.clientY);
    const timeline = el?.closest(".timeline") as HTMLElement | null;
    if (!timeline) {
      setDropPreview(null);
      return;
    }
    const dayAttr = timeline.dataset.day;
    if (!dayAttr) return;
    lastScheduleDragRef.current = {
      clientY: e.clientY,
      dayKey: dayAttr,
      taskId: cur.taskId,
    };
    const rect = timeline.getBoundingClientRect();
    const startMin = yToMinutes(e.clientY - rect.top);
    const task = findTask(cur.taskId);
    const durationMin =
      dragTaskRef.current?.id === cur.taskId
        ? dragTaskRef.current.estimatedMinutes
        : resolveTaskDuration(task);
    setDropPreview({
      dayKey: dayAttr,
      startMin,
      durationMin,
      label: task?.title ?? dragTaskRef.current?.title,
    });
  }

  async function onTaskPointerUp(e: ReactPointerEvent) {
    const cur = touchDrag.current;
    if (!cur || cur.pointerId !== e.pointerId) return;
    if (!cur.activated) {
      clearTouchHoldTimer();
      touchDrag.current = null;
      dragTaskRef.current = null;
      setDraggingTaskId(null);
      return;
    }
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const timeline = el?.closest(".timeline") as HTMLElement | null;
    const task = findTask(cur.taskId);
    clearTouchDrag();
    if (!timeline || !task) return;
    const dayAttr = timeline.dataset.day;
    if (!dayAttr) return;
    const [y, m, d] = dayAttr.split("-").map(Number);
    const day = new Date(y!, m! - 1, d!);
    day.setHours(0, 0, 0, 0);
    const rect = timeline.getBoundingClientRect();
    const startMin = yToMinutes(e.clientY - rect.top);
    await scheduleTask(task, day, Math.floor(startMin / 60), startMin % 60);
  }

  function previewFromClient(
    clientY: number,
    dayAttr: string,
    taskId: string | null,
  ) {
    const col = document.querySelector(
      `[data-day="${dayAttr}"]`,
    ) as HTMLElement | null;
    if (!col) return;
    const rect = col.getBoundingClientRect();
    const startMin = yToMinutes(clientY - rect.top);
    const task = findTask(taskId);
    const durationMin =
      dragTaskRef.current &&
      (!taskId || dragTaskRef.current.id === taskId)
        ? dragTaskRef.current.estimatedMinutes
        : resolveTaskDuration(task);
    setDropPreview({
      dayKey: dayAttr,
      startMin,
      durationMin,
      label: task?.title ?? dragTaskRef.current?.title,
    });
  }
  previewFromClientRef.current = previewFromClient;

  function previewFromDrag(e: DragEvent, day: Date, taskId: string | null) {
    const key = dayKey(day);
    lastScheduleDragRef.current = {
      clientY: e.clientY,
      dayKey: key,
      taskId,
    };
    scheduleAutoScroll.update(e.clientY);
    previewFromClient(e.clientY, key, taskId);
  }

  async function onDrop(e: DragEvent, day: Date) {
    e.preventDefault();
    const taskId =
      e.dataTransfer.getData("application/x-dms-task") ||
      draggingTaskId ||
      dragTaskRef.current?.id ||
      "";
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const startMin = yToMinutes(e.clientY - rect.top);
    const h = Math.floor(startMin / 60);
    const m = startMin % 60;
    setDropPreview(null);
    setDraggingTaskId(null);
    dragTaskRef.current = null;
    lastScheduleDragRef.current = null;
    scheduleAutoScroll.stop();

    if (taskId) {
      const task = findTask(taskId);
      if (task) await scheduleTask(task, day, h, m);
    }
  }

  async function completeBlock(block: PlanningBlock) {
    await completeBlockMut.mutateAsync(block.id);
    if (selected?.id === block.id) setSelected(null);
  }

  async function resizeBlock(block: PlanningBlock, hoursDelta: number) {
    const end = new Date(block.endTime);
    end.setMinutes(end.getMinutes() + hoursDelta * 60);
    if (end <= new Date(block.startTime)) return;
    const updated = await updateBlock.mutateAsync({
      id: block.id,
      body: { endTime: end.toISOString() },
    });
    setSelected(updated);
  }

  const [minorPerHour] = useCalendarMinorPerHour();
  const [timeFormat] = useTimeFormat();
  const { colors: entityColors } = useEntityTaskColors();
  const [showTaskLocationPath] = useShowTaskLocationPath();
  const foldersQuery = useFoldersQuery("task");
  const folders = foldersQuery.data ?? [];
  const projectsQuery = useProjectsQuery();
  const projects = projectsQuery.data ?? [];
  function openReminderTarget(r: Reminder) {
    const blockId =
      r.planningBlockId ||
      (r.objectType === "planning_block" ? r.objectId : null);
    if (blockId) {
      const block = blocks.find((b) => b.id === blockId);
      if (block) {
        setSelected(block);
        return;
      }
    }
    if (r.objectType === "calendar_event") {
      const ev = events.find((e) => e.id === r.objectId);
      if (ev) {
        setSelectedEvent(ev);
        return;
      }
    }
    const taskId = r.taskId || (r.objectType === "task" ? r.objectId : null);
    if (taskId) {
      const block = blocks.find((b) => b.taskId === taskId);
      if (block) setSelected(block);
    }
  }

  function reminderIsOpenable(r: Reminder) {
    const blockId =
      r.planningBlockId ||
      (r.objectType === "planning_block" ? r.objectId : null);
    if (blockId && blocks.some((b) => b.id === blockId)) return true;
    if (
      r.objectType === "calendar_event" &&
      events.some((e) => e.id === r.objectId)
    ) {
      return true;
    }
    const taskId = r.taskId || (r.objectType === "task" ? r.objectId : null);
    return Boolean(taskId && blocks.some((b) => b.taskId === taskId));
  }

  function renderPlannerReminder(r: Reminder) {
    const subject = reminderSubject(r, {
      taskMap,
      blocks,
      events,
      projects,
    });
    const meta = [
      subject.kindLabel,
      new Date(r.fireAt).toLocaleString(),
      r.minutesBefore > 0 ? `${r.minutesBefore}m before` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const inner = (
      <>
        <div className="planner-reminder-title">{subject.title}</div>
        <div className="task-meta">{meta}</div>
      </>
    );
    if (reminderIsOpenable(r)) {
      return (
        <button
          key={r.id}
          type="button"
          className="planner-reminder-row planner-reminder-row--openable"
          onClick={() => openReminderTarget(r)}
        >
          {inner}
        </button>
      );
    }
    return (
      <div key={r.id} className="planner-reminder-row">
        {inner}
      </div>
    );
  }

  const tickMin = tickMinFromMinorPerHour(minorPerHour);
  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let m = 0; m < 24 * 60; m += tickMin) out.push(m);
    return out;
  }, [tickMin]);
  const tickH = (tickMin / 60) * HOUR_H;
  const colCount = visibleDays.length;
  const gridCols = `${gutterWidth(timeFormat)}px repeat(${colCount}, 1fr)`;
  const step = span === "day" ? 1 : 7;
  const today = useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);

  useScrollTimelineToHour(
    timelineScrollRef,
    timelineScrollHour,
    HOUR_H,
    `${span}:${dayKey(anchor)}`,
  );

  function isTaskOpen(task: Task | undefined) {
    return !task || (isOpenTaskStatus(task.status) && !task.archived);
  }

  const selectedTask = selected
    ? (findTask(selected.taskId) ?? taskMap[selected.taskId])
    : undefined;
  const selectedBudget =
    selectedTask?.estimatedMinutes ?? defaultEstimatedMinutes;
  const selectedUsed = selectedTask?.scheduledMinutes;
  const selectedRemaining = selectedTask?.remainingMinutes;
  const selectedSiblingCount = selected
    ? blocks.filter(
        (b) => b.taskId === selected.taskId && b.status !== "cancelled",
      ).length
    : 0;
  const selectedIsSplit =
    selectedSiblingCount > 1 ||
    (selectedRemaining != null && selectedRemaining > 0);

  return (
    <div className={phone ? "planner-page planner-phone" : "planner-page"}>
      <div className={`page-head${phone ? " planner-phone-toolbar" : ""}`}>
        {!phone && (
          <div>
            <h1>Planner</h1>
            <p>Drag a task onto the timeline to create a Planning block.</p>
          </div>
        )}
        <div className="cal-toolbar">
          <button
            className="btn secondary"
            type="button"
            aria-label="Previous"
            onClick={() => setAnchor(addDays(anchor, -step))}
          >
            ←
          </button>
          <MiniCalendarPopover
            value={anchor}
            compact={phone}
            onChange={(day) => {
              setAnchor(day);
              if (phone) setSpan("day");
            }}
          />
          <button
            className="btn secondary"
            type="button"
            onClick={() => setAnchor(new Date())}
          >
            Today
          </button>
          <button
            className="btn secondary"
            type="button"
            aria-label="Next"
            onClick={() => setAnchor(addDays(anchor, step))}
          >
            →
          </button>
          {phone && (
            <>
              <button
                className={`btn ${span === "day" ? "" : "secondary"}`}
                type="button"
                onClick={() => setSpan("day")}
              >
                Day
              </button>
              <button
                className={`btn ${span === "week" ? "" : "secondary"}`}
                type="button"
                onClick={() => setSpan("week")}
              >
                Week
              </button>
            </>
          )}
        </div>
      </div>

      <div
        className={`planner-layout${span === "day" ? " planner-day" : ""}${phone ? " planner-stack" : ""}`}
      >
        <div className="panel planner-cal timeline-frame">
          <div className="week-head" style={{ gridTemplateColumns: gridCols }}>
            <div />
            {visibleDays.map((d) => (
              <div
                key={d.toISOString()}
                className={`day-label${sameDay(d, today) ? " today" : ""}`}
              >
                {d.toLocaleDateString(
                  undefined,
                  phone || compact
                    ? { weekday: "short", day: "numeric" }
                    : span === "day"
                      ? { weekday: "long", month: "short", day: "numeric" }
                      : { weekday: "short", month: "short", day: "numeric" },
                )}
              </div>
            ))}
          </div>

          <AllDayLane
            gridTemplateColumns={gridCols}
            days={visibleDays}
            eventsByDay={visibleDays.map((d) =>
              visibleEvents.filter(
                (ev) =>
                  ev.allDay &&
                  coversLocalDay(ev.startTime, ev.endTime, d, true),
              ),
            )}
            onSelect={setSelectedEvent}
          />

          <div
            className="timeline-shell"
            ref={timelineScrollRef}
            onDragOver={(e) => {
              if (!draggingTaskId && !dragTaskRef.current) return;
              e.preventDefault();
              scheduleAutoScroll.update(e.clientY);
              const last = lastScheduleDragRef.current;
              if (last) {
                last.clientY = e.clientY;
              } else {
                lastScheduleDragRef.current = {
                  clientY: e.clientY,
                  dayKey: dayKey(visibleDays[0]!),
                  taskId: draggingTaskId,
                };
              }
            }}
            onDragLeave={(e) => {
              const next = e.relatedTarget as Node | null;
              if (next && e.currentTarget.contains(next)) return;
              scheduleAutoScroll.stop();
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: gridCols,
                ["--hour-h" as string]: `${HOUR_H}px`,
                ["--tick-h" as string]: `${tickH}px`,
              }}
            >
            <div className="hours">
              {ticks.map((m) => {
                const major = m % 60 === 0;
                return (
                  <div
                    className={`hour-label${major ? " major" : " minor"}`}
                    key={m}
                    style={{ height: tickH }}
                  >
                    {major ? (
                      <span className="hour-label-text">
                        {formatTickLabel(m, timeFormat)}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {visibleDays.map((day) => {
              const key = dayKey(day);
              const dayBlocks = blocks.filter(
                (b) =>
                  b.status !== "cancelled" &&
                  coversLocalDay(b.startTime, b.endTime, day, false),
              );
              const dayEvents = visibleEvents.filter(
                (ev) =>
                  !ev.allDay &&
                  coversLocalDay(ev.startTime, ev.endTime, day, false),
              );
              const preview =
                dropPreview?.dayKey === key ? dropPreview : null;
              const isToday = sameDay(day, today);
              const timedItems: TimedLayoutItem[] = [
                ...dayEvents.map((ev) => ({
                  id: timedEventLayoutId(ev.id),
                  startMs: new Date(ev.startTime).getTime(),
                  endMs: Math.max(
                    new Date(ev.startTime).getTime() + 60_000,
                    new Date(ev.endTime).getTime(),
                  ),
                })),
                ...dayBlocks.map((b) => ({
                  id: timedPlanLayoutId(b.id),
                  startMs: new Date(b.startTime).getTime(),
                  endMs: Math.max(
                    new Date(b.startTime).getTime() + 60_000,
                    new Date(b.endTime).getTime(),
                  ),
                })),
              ];
              const columns = layoutTimedColumns(timedItems);
              return (
                <div
                  key={key}
                  className={`timeline${isToday ? " today" : ""}`}
                  data-day={key}
                  style={{ minHeight: 24 * HOUR_H }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                    previewFromDrag(e, day, draggingTaskId);
                  }}
                  onDragLeave={(e) => {
                    const next = e.relatedTarget as Node | null;
                    if (next && e.currentTarget.contains(next)) return;
                    setDropPreview((p) => (p?.dayKey === key ? null : p));
                  }}
                  onDrop={(e) => void onDrop(e, day)}
                >
                  {ticks.map((m) => {
                    const major = m % 60 === 0;
                    const active =
                      preview != null &&
                      Math.floor(preview.startMin / tickMin) * tickMin === m;
                    return (
                      <div
                        className={
                          active
                            ? `hour-line${major ? " major" : " minor"} drop-active`
                            : `hour-line${major ? " major" : " minor"}`
                        }
                        key={m}
                        style={{ height: tickH }}
                      />
                    );
                  })}
                  <NowLine day={day} hourH={HOUR_H} />
                  {preview && (
                    <div
                      className="drop-preview"
                      style={{
                        top: minutesToY(preview.startMin),
                        height: Math.max(
                          28,
                          (preview.durationMin / 60) * HOUR_H,
                        ),
                      }}
                    >
                      <span>
                        {preview.label ?? "Drop"} ·{" "}
                        {formatTimeShort(
                          setDayMinutes(day, preview.startMin),
                          timeFormat,
                        )}
                        {" · "}
                        {preview.durationMin >= 60
                          ? `${Math.floor(preview.durationMin / 60)}h${
                              preview.durationMin % 60
                                ? ` ${preview.durationMin % 60}m`
                                : ""
                            }`
                          : `${preview.durationMin}m`}
                      </span>
                    </div>
                  )}
                  {dayEvents.map((ev) => {
                    const s = new Date(ev.startTime);
                    const e = new Date(ev.endTime);
                    const { top, height } = blockGeometry(s, e, HOUR_H);
                    const meet = eventMeetingUrl(ev);
                    const col = timedColumnStyle(
                      columns.get(timedEventLayoutId(ev.id)),
                    );
                    return (
                      <div
                        key={ev.id}
                        className={`block event${meet ? " has-meet" : ""}`}
                        style={{ top, height, ...col }}
                        title={eventTooltip(ev)}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedEvent(ev)}
                        onKeyDown={(ke) => {
                          if (ke.key === "Enter" || ke.key === " ") {
                            ke.preventDefault();
                            setSelectedEvent(ev);
                          }
                        }}
                      >
                        <div className="block-title">{ev.title}</div>
                        {meet ? (
                          <>
                            <a
                              className="block-meet"
                              href={meet}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(ce) => ce.stopPropagation()}
                            >
                              Join
                            </a>
                            {shouldShowMeetingUrlText(ev, meet) ? (
                              <a
                                className="block-meet-url"
                                href={meet}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(ce) => ce.stopPropagation()}
                              >
                                {meet}
                              </a>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    );
                  })}
                  {dayBlocks.map((b) => {
                    const task = taskMap[b.taskId];
                    return (
                      <PlanBlock
                        key={b.id}
                        block={b}
                        title={task?.title ?? "Plan"}
                        status={task?.status}
                        archived={task?.archived}
                        day={day}
                        columnStyle={timedColumnStyle(
                          columns.get(timedPlanLayoutId(b.id)),
                        )}
                        locationLabel={
                          showTaskLocationPath && task
                            ? taskLocationPathLabel(task, folders, projects)
                            : null
                        }
                        accentColor={
                          task
                            ? resolveTaskAccentColor(task, entityColors, folders)
                            : null
                        }
                        onOpen={() => setSelected(b)}
                        timerRunning={Boolean(task?.timerStartedAt)}
                        onComplete={() => completeBlock(b)}
                        onMovePreview={setDropPreview}
                        onCommit={async (next) => {
                          await updateBlock.mutateAsync({
                            id: b.id,
                            body: next,
                          });
                        }}
                      />
                    );
                  })}
                </div>
              );
            })}
            </div>
          </div>
        </div>

        <aside className="unscheduled planner-tasks">
          <h2>{phone ? "Tasks" : "Unscheduled"}</h2>
          <div className="planner-task-scroll">
          {unscheduled.length === 0 ? (
            <div className="empty">
              All active tasks are scheduled — or create one in Tasks.
            </div>
          ) : (
            unscheduled.map((task) => {
              const dueLabel = formatDueDate(task.dueAt);
              const accent = resolveTaskAccentColor(
                task,
                entityColors,
                folders,
              );
              const locationLabel = showTaskLocationPath
                ? taskLocationPathLabel(task, folders, projects)
                : null;
              const budget =
                task.estimatedMinutes ?? defaultEstimatedMinutes;
              const used = task.scheduledMinutes ?? 0;
              const remaining =
                task.remainingMinutes ?? Math.max(0, budget - used);
              const usedPct =
                budget > 0 ? Math.min(100, (used / budget) * 100) : 0;
              return (
                <div
                  key={task.id}
                  className={`drag-task todo-card${draggingTaskId === task.id ? " is-dragging" : ""}${accent ? " has-entity-color" : ""}`}
                  style={
                    accent
                      ? ({
                          ["--entity-color" as string]: accent,
                        } as CSSProperties)
                      : undefined
                  }
                  draggable={!phone}
                  onDragStart={(e) => onDragStart(e, task)}
                  onDragEnd={onDragEnd}
                  onPointerDown={(e) => onTaskPointerDown(e, task)}
                  onPointerMove={onTaskPointerMove}
                  onPointerUp={(e) => void onTaskPointerUp(e)}
                  onPointerCancel={clearTouchDrag}
                >
                  <div className="task-title">
                    {task.title}
                    {task.subtaskProgress && (
                      <span
                        className={`subtask-badge${
                          task.subtaskProgress.completed ===
                          task.subtaskProgress.total
                            ? " all-done"
                            : ""
                        }`}
                      >
                        {task.subtaskProgress.completed}/
                        {task.subtaskProgress.total}
                      </span>
                    )}
                  </div>
                  <div className="task-meta">
                    {formatMinutesCompact(budget)}
                    {dueLabel ? (
                      <>
                        {" · "}
                        <span className="due">{dueLabel}</span>
                      </>
                    ) : null}
                    {locationLabel ? (
                      <span className="task-location-path">
                        {" · "}
                        {locationLabel}
                      </span>
                    ) : null}
                  </div>
                  <div className="planner-task-progress">
                    <div
                      className="planner-task-progress-track"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={budget}
                      aria-valuenow={used}
                      aria-label={`${formatMinutesCompact(remaining)} left`}
                    >
                      <span style={{ width: `${usedPct}%` }} />
                    </div>
                    <span className="planner-task-progress-label">
                      {formatMinutesCompact(remaining)} left
                    </span>
                  </div>
                </div>
              );
            })
          )}
          {phone && upcomingReminders.length > 0 && (
            <>
              <h2 style={{ marginTop: 24 }}>Reminders</h2>
              {upcomingReminders.slice(0, 8).map((r) => renderPlannerReminder(r))}
            </>
          )}
          </div>
        </aside>

        {!phone && (
          <aside className="planner-reminders">
            <h2>Reminders</h2>
            {upcomingReminders.length === 0 ? (
              <div className="empty">No upcoming reminders.</div>
            ) : (
              upcomingReminders.slice(0, 24).map((r) => renderPlannerReminder(r))
            )}
          </aside>
        )}
      </div>

      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{taskMap[selected.taskId]?.title ?? "Planning block"}</h3>
            {showTaskLocationPath && taskMap[selected.taskId] ? (
              <p className="task-meta task-location-path">
                {taskLocationPathLabel(
                  taskMap[selected.taskId]!,
                  folders,
                  projects,
                )}
              </p>
            ) : null}
            <p className="task-meta">
              {new Date(selected.startTime).toLocaleString()} →{" "}
              {new Date(selected.endTime).toLocaleString()}
            </p>
            <p className="task-meta">
              Reminder:{" "}
              {reminders.find((r) => r.planningBlockId === selected.id)
                ? `${reminders.find((r) => r.planningBlockId === selected.id)!.minutesBefore} min before (fires ${new Date(reminders.find((r) => r.planningBlockId === selected.id)!.fireAt).toLocaleString()})`
                : "none"}
            </p>
            {selectedIsSplit ? (
              <p className="task-meta">
                Part of {formatMinutesCompact(selectedBudget)}
                {selectedUsed != null
                  ? ` · ${formatMinutesCompact(selectedUsed)} used`
                  : ""}
                {selectedRemaining != null && selectedRemaining > 0
                  ? `, ${formatMinutesCompact(selectedRemaining)} left`
                  : ""}
              </p>
            ) : null}
            <div className="modal-actions" style={{ flexWrap: "wrap" }}>
              <TaskTimerButton task={taskMap[selected.taskId]} />
              <button
                className="btn secondary"
                type="button"
                onClick={() => void resizeBlock(selected, -0.5)}
              >
                −30m
              </button>
              <button
                className="btn secondary"
                type="button"
                onClick={() => void resizeBlock(selected, 0.5)}
              >
                +30m
              </button>
              <button
                className="btn secondary"
                type="button"
                onClick={async () => {
                  await removeBlock.mutateAsync(selected.id);
                  setSelected(null);
                }}
              >
                Unschedule
              </button>
              {isTaskOpen(taskMap[selected.taskId]) &&
              selected.status !== "completed" ? (
                <button
                  className="btn plan"
                  type="button"
                  onClick={() => void completeBlock(selected)}
                >
                  {selectedIsSplit ? "Done with this block" : "Mark done"}
                </button>
              ) : null}
              <button
                className="btn secondary"
                type="button"
                onClick={() => setSelected(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedEvent && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedEvent(null)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{selectedEvent.title}</h3>
            <p className="task-meta">
              {new Date(selectedEvent.startTime).toLocaleString()} →{" "}
              {new Date(selectedEvent.endTime).toLocaleString()}
            </p>
            {selectedEvent.location ? (
              <p className="task-meta">{selectedEvent.location}</p>
            ) : null}
            {(() => {
              const meetUrl = eventMeetingUrl(selectedEvent);
              if (!meetUrl) return null;
              return (
                <div className="event-meeting">
                  <p className="task-meta">
                    <a
                      className="btn meet-join-btn"
                      href={meetUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Join meeting
                    </a>
                  </p>
                  {shouldShowMeetingUrlText(selectedEvent, meetUrl) ? (
                    <p className="task-meta meet-url-wrap">
                      <a
                        className="meet-url"
                        href={meetUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {meetUrl}
                      </a>
                    </p>
                  ) : null}
                </div>
              );
            })()}
            {plainEventText(selectedEvent.description) ? (
              <div className="event-detail-desc">
                {plainEventText(selectedEvent.description)}
              </div>
            ) : null}
            <div className="modal-actions">
              <button
                className="btn secondary"
                type="button"
                onClick={() => setSelectedEvent(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
