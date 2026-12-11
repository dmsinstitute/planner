import {
  type CSSProperties,
  type FormEvent,
  type WheelEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  isOpenTaskStatus,
  type CalendarEvent,
  type PlanningBlock,
  type Task,
} from "@dms/shared";
import { PlanBlock } from "../components/PlanBlock";
import { IconCheck } from "../components/NavIcons";
import TaskTimerButton from "../components/TaskTimerButton";
import EventSchedulePicker, {
  defaultScheduleForDay,
  scheduleToIso,
  type EventScheduleValue,
} from "../components/EventSchedulePicker";
import MiniCalendarPopover from "../components/MiniCalendarPopover";
import NowLine from "../components/NowLine";
import AllDayLane from "../components/AllDayLane";
import {
  useCalendarsQuery,
  useUpdateCalendarMutation,
} from "../hooks/useCalendars";
import {
  useCreateEventMutation,
  useEventsQuery,
  useRemoveEventMutation,
} from "../hooks/useEvents";
import {
  useCompletePlanningBlockMutation,
  usePlanningBlocksQuery,
  useUpdatePlanningBlockMutation,
} from "../hooks/usePlanningBlocks";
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
import {
  useCalendarMinorPerHour,
  useShowCalendarSources,
  tickMinFromMinorPerHour,
} from "../hooks/useCalendarGridPrefs";
import {
  useScrollTimelineToHour,
  useTimelineScrollHour,
} from "../hooks/useTimelineScrollHour";
import { useGoogleSyncMutation, useAutoGoogleSync } from "../hooks/useGoogleSync";
import { defaultGoogleSyncRange } from "../lib/googleSyncRange";
import {
  eventMeetingUrl,
  eventTooltip,
  plainEventText,
  shouldShowMeetingUrlText,
} from "../lib/calendarEventUi";
import { COMPACT_MAX_WIDTH } from "../lib/platform";
import {
  CALENDAR_ZOOM_LEVELS,
  DEFAULT_CALENDAR_ZOOM,
  addDays,
  blockGeometry,
  clampCalendarZoom,
  coversLocalDay,
  formatTickLabel,
  gutterWidth,
  layoutTimedColumns,
  minutesToY,
  sameDay,
  shouldShowTickLabel,
  startOfWeek,
  timedColumnStyle,
  timedEventLayoutId,
  timedPlanLayoutId,
  type TimedLayoutItem,
} from "../lib/timeline";
import { useUiPrefs } from "../hooks/useUiPrefs";
import { useTimeFormat } from "../hooks/useTimeFormat";

type View = "day" | "week" | "month";

function dayKey(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isTaskDone(task: Task | undefined) {
  if (!task) return false;
  return task.archived || task.status === "completed" || task.status === "cancelled";
}

function useCalendarZoom() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const [raw, setRaw] = useState(() => {
    if (
      prefs.calendarZoom != null &&
      Number.isFinite(prefs.calendarZoom)
    ) {
      return clampCalendarZoom(prefs.calendarZoom);
    }
    try {
      const v = localStorage.getItem("dms-calendar-zoom");
      if (v != null) return clampCalendarZoom(Number(v));
    } catch {
      /* ignore */
    }
    return DEFAULT_CALENDAR_ZOOM;
  });

  useEffect(() => {
    if (prefs.calendarZoom != null) {
      setRaw(clampCalendarZoom(prefs.calendarZoom));
    }
  }, [prefs.calendarZoom]);

  useEffect(() => {
    try {
      localStorage.setItem("dms-calendar-zoom", String(raw));
    } catch {
      /* ignore */
    }
  }, [raw]);

  const zoom = CALENDAR_ZOOM_LEVELS[raw]!;
  const setZoomIndex = (next: number | ((prev: number) => number)) => {
    setRaw((prev) => {
      const value = clampCalendarZoom(
        typeof next === "function" ? next(prev) : next,
      );
      if (!loading) void patchUiPrefs({ calendarZoom: value });
      return value;
    });
  };

  return { zoomIndex: raw, zoom, setZoomIndex };
}

export default function CalendarPage() {
  const compact = useCompactUi();
  const phone = usePhoneUi();
  const [view, setView] = useState<View>(() =>
    typeof window !== "undefined" && window.innerWidth <= COMPACT_MAX_WIDTH
      ? "day"
      : "week",
  );
  const [anchor, setAnchor] = useState(() => new Date());
  const [showCreate, setShowCreate] = useState(false);
  const [selected, setSelected] = useState<PlanningBlock | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(
    null,
  );
  const [movePreview, setMovePreview] = useState<{
    dayKey: string;
    startMin: number;
    durationMin: number;
  } | null>(null);
  const [selectedBlockIds, setSelectedBlockIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [form, setForm] = useState({
    title: "",
    calendarId: "",
  });
  const [schedule, setSchedule] = useState<EventScheduleValue>(() =>
    defaultScheduleForDay(new Date()),
  );
  const { zoomIndex, zoom, setZoomIndex } = useCalendarZoom();
  const { hourH, snapMin, label: zoomLabel } = zoom;
  const [minorPerHour] = useCalendarMinorPerHour();
  const [showCalendarSources] = useShowCalendarSources();
  const [timeFormat] = useTimeFormat();
  const timelineScrollHour = useTimelineScrollHour();
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const { colors: entityColors } = useEntityTaskColors();
  const [showTaskLocationPath] = useShowTaskLocationPath();
  const foldersQuery = useFoldersQuery("task");
  const folders = foldersQuery.data ?? [];
  const projectsQuery = useProjectsQuery();
  const projects = projectsQuery.data ?? [];
  const tickMin = tickMinFromMinorPerHour(minorPerHour);

  useScrollTimelineToHour(
    timelineScrollRef,
    timelineScrollHour,
    hourH,
    view === "month" ? "skip" : `${view}:${dayKey(anchor)}:${hourH}`,
  );

  useEffect(() => {
    if (phone) setView("day");
    else if (compact) setView((v) => (v === "week" ? "day" : v));
  }, [phone, compact]);

  const range = useMemo(() => {
    if (view === "day") {
      const start = new Date(anchor);
      start.setHours(0, 0, 0, 0);
      const end = new Date(anchor);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }
    if (view === "week") {
      const start = startOfWeek(anchor);
      const end = addDays(start, 7);
      end.setMilliseconds(-1);
      return { start, end };
    }
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const end = new Date(
      anchor.getFullYear(),
      anchor.getMonth() + 1,
      0,
      23,
      59,
      59,
      999,
    );
    return { start, end };
  }, [anchor, view]);

  const rangeParams = useMemo(
    () => ({
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    }),
    [range],
  );

  const calendarsQuery = useCalendarsQuery();
  const eventsQuery = useEventsQuery(rangeParams);
  const blocksQuery = usePlanningBlocksQuery(rangeParams);
  const tasksQuery = useTasksQuery();

  const updateCalendar = useUpdateCalendarMutation();
  const createEvent = useCreateEventMutation();
  const removeEvent = useRemoveEventMutation();
  const updateBlock = useUpdatePlanningBlockMutation();
  const completeBlockMut = useCompletePlanningBlockMutation();
  const googleSync = useGoogleSyncMutation();
  useAutoGoogleSync(calendarsQuery.isFetched);

  const calendars = calendarsQuery.data ?? [];
  const events = eventsQuery.data ?? [];
  const blocks = blocksQuery.data ?? [];
  const tasks = tasksQuery.data ?? [];
  useEffect(() => {
    if (!form.calendarId && calendars[0]) {
      setForm((f) => ({
        ...f,
        calendarId:
          calendars.find((c) => c.isPrimary)?.id ?? calendars[0]!.id,
      }));
    }
  }, [calendars, form.calendarId]);

  const taskMap = useMemo(
    () => Object.fromEntries(tasks.map((t) => [t.id, t])),
    [tasks],
  );

  const planningCalIds = useMemo(
    () => new Set(calendars.filter((c) => c.isPlanning).map((c) => c.id)),
    [calendars],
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
      events.filter(
        (ev) =>
          !planningCalIds.has(ev.calendarId) &&
          (!ev.externalEventId || !blockExternalIds.has(ev.externalEventId)),
      ),
    [events, planningCalIds, blockExternalIds],
  );

  // Ctrl+click multi-select: Esc clears, click on empty timeline clears
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && selectedBlockIds.size > 0) {
        setSelectedBlockIds(new Set());
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedBlockIds.size]);

  function toggleSelectBlock(id: string) {
    setSelectedBlockIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelectionIfNeeded(e: React.MouseEvent) {
    // Click on empty timeline (not on a block) without Ctrl should clear multi-select
    if (e.ctrlKey || e.metaKey) return;
    if (selectedBlockIds.size > 0) setSelectedBlockIds(new Set());
  }

  async function handleBulkMove(draggedId: string, deltaMs: number) {
    if (deltaMs === 0 || selectedBlockIds.size <= 1) return;
    const others = blocks.filter(
      (b) => selectedBlockIds.has(b.id) && b.id !== draggedId,
    );
    if (others.length === 0) return;
    await Promise.all(
      others.map((b) => {
        const s = new Date(b.startTime);
        const e = new Date(b.endTime);
        const nextStart = new Date(s.getTime() + deltaMs);
        const nextEnd = new Date(e.getTime() + deltaMs);
        return updateBlock.mutateAsync({
          id: b.id,
          body: {
            startTime: nextStart.toISOString(),
            endTime: nextEnd.toISOString(),
          },
        });
      }),
    );
  }

  async function onCreateEvent(e: FormEvent) {
    e.preventDefault();
    const { startTime, endTime } = scheduleToIso(schedule);
    await createEvent.mutateAsync({
      calendarId: form.calendarId,
      title: form.title,
      startTime,
      endTime,
    });
    setShowCreate(false);
    setForm((f) => ({ ...f, title: "" }));
  }

  function openCreate(day: Date = anchor) {
    setSchedule(defaultScheduleForDay(day));
    setShowCreate(true);
  }

  async function completeBlock(block: PlanningBlock) {
    await completeBlockMut.mutateAsync(block.id);
    if (selected?.id === block.id) setSelected(null);
  }

  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let m = 0; m < 24 * 60; m += tickMin) out.push(m);
    return out;
  }, [tickMin]);
  const tickH = (tickMin / 60) * hourH;
  const dayHeight = 24 * hourH;
  const timelineVars = {
    "--hour-h": `${hourH}px`,
    "--tick-h": `${tickH}px`,
  } as CSSProperties;

  function onTimelineWheel(e: WheelEvent<HTMLDivElement>) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    if (e.deltaY < 0) setZoomIndex((z) => z + 1);
    else if (e.deltaY > 0) setZoomIndex((z) => z - 1);
  }

  function renderHourGutter() {
    return (
      <div className="hours">
        {ticks.map((m) => {
          const major = m % 60 === 0;
          const show = shouldShowTickLabel(m, tickMin);
          return (
            <div
              className={`hour-label${major ? " major" : " minor"}`}
              key={m}
              style={{ height: tickH }}
            >
              {show ? (
                <span className="hour-label-text">{formatTickLabel(m, timeFormat)}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }

  function renderDayColumn(day: Date) {
    const key = dayKey(day);
    const dayEvents = visibleEvents.filter(
      (ev) =>
        !ev.allDay && coversLocalDay(ev.startTime, ev.endTime, day, false),
    );
    const dayBlocks = blocks.filter(
      (b) =>
        b.status !== "cancelled" &&
        coversLocalDay(b.startTime, b.endTime, day, false),
    );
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
    const preview = movePreview?.dayKey === key ? movePreview : null;
    const isToday = sameDay(day, today);

    return (
      <div
        className={`timeline${isToday ? " today" : ""}`}
        style={{ minHeight: dayHeight }}
        key={day.toISOString()}
        data-day={key}
      >
        {ticks.map((m) => (
          <div
            className={`hour-line${m % 60 === 0 ? " major" : " minor"}`}
            key={m}
            style={{ height: tickH }}
          />
        ))}
        <NowLine day={day} hourH={hourH} />
        {preview && (
          <div
            className="drop-preview"
            style={{
              top: minutesToY(preview.startMin, hourH),
              height: Math.max(28, minutesToY(preview.durationMin, hourH)),
            }}
          />
        )}
        {dayEvents.map((ev) => {
          const s = new Date(ev.startTime);
          const e = new Date(ev.endTime);
          const { top, height } = blockGeometry(s, e, hourH);
          const desc = plainEventText(ev.description);
          const meet = eventMeetingUrl(ev);
          const col = timedColumnStyle(columns.get(timedEventLayoutId(ev.id)));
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
              onDoubleClick={async (de) => {
                de.stopPropagation();
                if (confirm(`Delete event “${ev.title}”?`)) {
                  await removeEvent.mutateAsync(ev.id);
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
              {desc && height >= 48 ? (
                <div className="block-desc">{desc}</div>
              ) : null}
            </div>
          );
        })}
        {dayBlocks.map((b) => {
          const task = taskMap[b.taskId];
          const isSelected = selectedBlockIds.has(b.id);
          return (
            <PlanBlock
              key={b.id}
              block={b}
              title={task?.title ?? "Plan"}
              status={task?.status}
              archived={task?.archived}
              day={day}
              hourH={hourH}
              snapMin={snapMin}
              interactive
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
              onMovePreview={setMovePreview}
              isSelected={isSelected}
              onToggleSelect={() => toggleSelectBlock(b.id)}
              onBulkMove={(deltaMs) => handleBulkMove(b.id, deltaMs)}
              onCommit={async (next) => {
                await updateBlock.mutateAsync({ id: b.id, body: next });
              }}
            />
          );
        })}
      </div>
    );
  }

  const weekDays = Array.from({ length: 7 }, (_, i) =>
    addDays(startOfWeek(anchor), i),
  );
  const gridCols = `${gutterWidth(timeFormat)}px repeat(7, 1fr)`;

  const monthCells = useMemo(() => {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const start = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [anchor]);

  const dayStrip = useMemo(() => {
    const start = startOfWeek(anchor);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [anchor]);

  const today = useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);

  const headerTitle =
    view === "month"
      ? anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" })
      : view === "week"
        ? `Week of ${startOfWeek(anchor).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
        : anchor.toLocaleDateString(undefined, {
            weekday: compact ? "short" : "long",
            month: "long",
            day: "numeric",
          });

  const weekdayLabels = useMemo(() => {
    const start = startOfWeek(new Date());
    return Array.from({ length: 7 }, (_, i) =>
      addDays(start, i).toLocaleDateString(undefined, { weekday: "short" }),
    );
  }, []);

  return (
    <div
      className={
        phone || compact ? "calendar-page cal-gcal" : "calendar-page"
      }
    >
      <div className={`page-head${phone || compact ? " cal-gcal-head" : ""}`}>
        {!phone && (
          <div>
            <h1>{compact ? headerTitle : "Calendar"}</h1>
            {!compact && (
              <p>Events and Planning blocks on one timeline.</p>
            )}
          </div>
        )}
        <div className="cal-toolbar">
          <button
            className="btn secondary"
            type="button"
            aria-label="Previous"
            onClick={() =>
              setAnchor(
                view === "month"
                  ? new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1)
                  : addDays(anchor, view === "day" ? -1 : -7),
              )
            }
          >
            ←
          </button>
          <MiniCalendarPopover
            value={anchor}
            compact={phone || compact}
            onChange={(day) => {
              setAnchor(day);
              if ((phone || compact) && view === "month") setView("day");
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
            onClick={() =>
              setAnchor(
                view === "month"
                  ? new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1)
                  : addDays(anchor, view === "day" ? 1 : 7),
              )
            }
          >
            →
          </button>
          <div className="cal-view-seg" role="group" aria-label="View">
            {(["day", "week", "month"] as View[]).map((v) => (
              <button
                key={v}
                className={view === v ? "on" : ""}
                type="button"
                onClick={() => setView(v)}
              >
                {v[0]!.toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
          {!compact && view !== "month" && (
            <div className="cal-zoom" role="group" aria-label="Time zoom">
              <button
                className="btn secondary"
                type="button"
                aria-label="Zoom out (coarser intervals)"
                title="Zoom out — larger time intervals"
                disabled={zoomIndex <= 0}
                onClick={() => setZoomIndex((z) => z - 1)}
              >
                −
              </button>
              <span className="cal-zoom-label" title="Grid / snap interval">
                {zoomLabel}
              </span>
              <button
                className="btn secondary"
                type="button"
                aria-label="Zoom in (finer intervals)"
                title="Zoom in — finer time intervals"
                disabled={zoomIndex >= CALENDAR_ZOOM_LEVELS.length - 1}
                onClick={() => setZoomIndex((z) => z + 1)}
              >
                +
              </button>
            </div>
          )}
          <button
            className={`btn${compact ? " cal-fab-inline" : ""}`}
            type="button"
            onClick={() => openCreate()}
          >
            {compact ? "+" : "New event"}
          </button>
          <button
            className="btn secondary"
            type="button"
            disabled={googleSync.isPending}
            title="Refresh from Google Calendar"
            onClick={() =>
              void googleSync
                .mutateAsync(defaultGoogleSyncRange())
                .catch((err) => {
                  alert(
                    err instanceof Error
                      ? err.message
                      : "Google sync failed — are you signed in with Google?",
                  );
                })
            }
          >
            {googleSync.isPending ? "Syncing…" : "Sync"}
          </button>
        </div>
      </div>

      {showCalendarSources && calendars.length > 0 && (
        <div className="calendar-toggles">
          {calendars.map((cal) => (
            <button
              key={cal.id}
              type="button"
              className={`toggle-pill ${cal.isVisible ? "on" : ""}`}
              onClick={() =>
                void updateCalendar.mutateAsync({
                  id: cal.id,
                  body: { isVisible: !cal.isVisible },
                })
              }
            >
              {cal.name}
              {cal.isPlanning ? " · Planning" : ""}
            </button>
          ))}
        </div>
      )}

      {selectedBlockIds.size > 0 && (
        <div className="multi-select-banner">
          <span>
            {selectedBlockIds.size} {selectedBlockIds.size === 1 ? "event selected" : "events selected"} —{" "}
            {selectedBlockIds.size > 1 ? "drag one to move all by same amount" : "Ctrl+click to add more"} · Ctrl+click to toggle, Esc to clear
          </span>
          <button
            type="button"
            className="btn secondary"
            onClick={() => setSelectedBlockIds(new Set())}
          >
            Clear
          </button>
        </div>
      )}

      {view === "month" && (
        <div className="cal-grid month panel">
          {weekdayLabels.map((w, i) => (
            <div className="cal-weekday" key={`${w}-${i}`}>
              {w}
            </div>
          ))}
          {monthCells.map((day) => {
              const dayEvents = visibleEvents.filter((ev) =>
                coversLocalDay(ev.startTime, ev.endTime, day, ev.allDay),
              );
              const dayBlocks = blocks.filter(
                (b) =>
                  b.status !== "cancelled" &&
                  coversLocalDay(b.startTime, b.endTime, day, false),
              );
            const inMonth = day.getMonth() === anchor.getMonth();
            const isToday = sameDay(day, today);
            return (
              <div
                role="button"
                tabIndex={0}
                className={`cal-cell${inMonth ? "" : " outside"}${isToday ? " today" : ""}`}
                key={day.toISOString()}
                aria-label={day.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}
                onClick={() => {
                  setAnchor(day);
                  setView("day");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setAnchor(day);
                    setView("day");
                  }
                }}
              >
                <div className={`day-num${isToday ? " today" : ""}`}>
                  {day.getDate()}
                </div>
                {dayEvents.slice(0, 2).map((ev) => (
                  <div
                    className={`cal-chip${eventMeetingUrl(ev) ? " has-meet" : ""}`}
                    key={ev.id}
                    title={eventTooltip(ev)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedEvent(ev);
                    }}
                  >
                    {ev.title}
                  </div>
                ))}
                {dayBlocks.slice(0, compact ? 1 : 2).map((b) => {
                  const task = taskMap[b.taskId];
                  const done = isTaskDone(task);
                  const accent = task
                    ? resolveTaskAccentColor(task, entityColors, folders)
                    : null;
                  const path =
                    showTaskLocationPath && task
                      ? taskLocationPathLabel(task, folders, projects)
                      : null;
                  return (
                    <div
                      className={`cal-chip plan${done ? " done" : ""}${task?.timerStartedAt ? " timing" : ""}${accent ? " has-entity-color" : ""}${path ? " has-path" : ""}`}
                      key={b.id}
                      title={
                        path
                          ? [task?.title ?? "Plan", path]
                              .filter(Boolean)
                              .join("\n")
                          : task?.title ?? "Plan"
                      }
                      style={
                        accent
                          ? ({
                              ["--entity-color" as string]: accent,
                            } as CSSProperties)
                          : undefined
                      }
                      onClick={() => setSelected(b)}
                    >
                      {!compact && (
                        <button
                          type="button"
                          className={`chip-complete${done ? " done" : ""}`}
                          aria-label={
                            done
                              ? "Already done"
                              : `Mark “${task?.title ?? "Plan"}” done`
                          }
                          disabled={done}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!done) void completeBlock(b);
                          }}
                        >
                          <IconCheck size={10} />
                        </button>
                      )}
                      <span className="chip-text">
                        <span className="chip-title">
                          {task?.title ?? "Plan"}
                        </span>
                        {path ? (
                          <span className="chip-path">{path}</span>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {view === "week" && (
        <div
          className="panel timeline-frame"
          style={timelineVars}
        >
          <div className="week-head" style={{ gridTemplateColumns: gridCols }}>
            <div />
            {weekDays.map((d) => (
              <div
                key={d.toISOString()}
                className={`day-label${sameDay(d, today) ? " today" : ""}`}
              >
                {d.toLocaleDateString(
                  undefined,
                  phone || compact
                    ? { weekday: "short", day: "numeric" }
                    : { weekday: "short", month: "short", day: "numeric" },
                )}
              </div>
            ))}
          </div>
          <AllDayLane
            gridTemplateColumns={gridCols}
            days={weekDays}
            eventsByDay={weekDays.map((d) =>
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
            onWheel={onTimelineWheel}
            onClick={(e) => {
              const t = e.target as HTMLElement;
              if (t.closest(".block.plan")) return;
              if ((e as unknown as MouseEvent).ctrlKey || (e as unknown as MouseEvent).metaKey) return;
              if (selectedBlockIds.size > 0) setSelectedBlockIds(new Set());
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: gridCols }}>
              {renderHourGutter()}
              {weekDays.map((d) => renderDayColumn(d))}
            </div>
          </div>
        </div>
      )}

      {view === "day" && (
        <div
          className="panel timeline-frame cal-day-shell"
          style={timelineVars}
        >
          {compact && (
            <div className="cal-day-strip" role="tablist" aria-label="Week days">
              {dayStrip.map((d) => {
                const active = sameDay(d, anchor);
                const isToday = sameDay(d, today);
                return (
                  <button
                    key={d.toISOString()}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`cal-day-pill${active ? " on" : ""}${isToday ? " today" : ""}`}
                    onClick={() => setAnchor(d)}
                  >
                    <span className="wd">
                      {d.toLocaleDateString(undefined, { weekday: "narrow" })}
                    </span>
                    <span className="dn">{d.getDate()}</span>
                  </button>
                );
              })}
            </div>
          )}
          {!compact && (
            <div className="cal-day-title">
              {anchor.toLocaleDateString(undefined, {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </div>
          )}
          <AllDayLane
            gridTemplateColumns={`${gutterWidth(timeFormat)}px 1fr`}
            days={[anchor]}
            eventsByDay={[
              visibleEvents.filter(
                (ev) =>
                  ev.allDay &&
                  coversLocalDay(ev.startTime, ev.endTime, anchor, true),
              ),
            ]}
            onSelect={setSelectedEvent}
          />
          <div
            className="timeline-shell"
            ref={timelineScrollRef}
            onWheel={onTimelineWheel}
            onClick={(e) => {
              const t = e.target as HTMLElement;
              if (t.closest(".block.plan")) return;
              if ((e as unknown as MouseEvent).ctrlKey || (e as unknown as MouseEvent).metaKey) return;
              if (selectedBlockIds.size > 0) setSelectedBlockIds(new Set());
            }}
          >
            <div
              className="day-view"
              style={{ gridTemplateColumns: `${gutterWidth(timeFormat)}px 1fr` }}
            >
              {renderHourGutter()}
              {renderDayColumn(anchor)}
            </div>
          </div>
        </div>
      )}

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
            <div className="modal-actions" style={{ flexWrap: "wrap" }}>
              <TaskTimerButton task={taskMap[selected.taskId]} />
              {!taskMap[selected.taskId] ||
              (isOpenTaskStatus(taskMap[selected.taskId]!.status) &&
                !taskMap[selected.taskId]!.archived) ? (
                <button
                  className="btn plan"
                  type="button"
                  onClick={() => void completeBlock(selected)}
                >
                  Mark done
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
            ) : (
              <p className="task-meta">No description</p>
            )}
            <div className="modal-actions" style={{ flexWrap: "wrap" }}>
              <button
                className="btn secondary"
                type="button"
                onClick={async () => {
                  if (confirm(`Delete event “${selectedEvent.title}”?`)) {
                    await removeEvent.mutateAsync(selectedEvent.id);
                    setSelectedEvent(null);
                  }
                }}
              >
                Delete
              </button>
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

      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <form
            className="modal event-composer"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void onCreateEvent(e)}
          >
            <h3>New event</h3>
            <div className="form-grid">
              <div className="field">
                <label>Title</label>
                <input
                  className="input"
                  required
                  autoFocus
                  placeholder="Add title"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </div>
              <EventSchedulePicker value={schedule} onChange={setSchedule} />
              <div className="field">
                <label>Calendar</label>
                <select
                  className="select"
                  value={form.calendarId}
                  onChange={(e) =>
                    setForm({ ...form, calendarId: e.target.value })
                  }
                >
                  {calendars
                    .filter((c) => !c.isPlanning)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn secondary"
                type="button"
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </button>
              <button className="btn" type="submit">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
