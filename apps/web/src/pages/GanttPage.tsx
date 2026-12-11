import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Project, Task, TaskDependency } from "@dms/shared";
import { api } from "../api/client";

type Zoom = "day" | "week" | "month";

type Bar = {
  task: Task;
  start: Date;
  end: Date;
  leftPct: number;
  widthPct: number;
  rowIndex: number;
};

const LABEL_W = 168;
const ROW_H = 40;

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function tickStepDays(zoom: Zoom): number {
  if (zoom === "day") return 1;
  if (zoom === "week") return 7;
  return 14;
}

function rangePaddingDays(zoom: Zoom): { before: number; after: number } {
  if (zoom === "day") return { before: 3, after: 14 };
  if (zoom === "week") return { before: 7, after: 28 };
  return { before: 14, after: 60 };
}

function taskWindow(task: Task): { start: Date; end: Date } | null {
  const start = task.earliestStart
    ? new Date(task.earliestStart)
    : task.dueAt
      ? new Date(
          new Date(task.dueAt).getTime() -
            (task.estimatedMinutes ?? 180) * 60_000,
        )
      : null;
  const end = task.dueAt
    ? new Date(task.dueAt)
    : start
      ? new Date(
          start.getTime() + (task.estimatedMinutes ?? 180) * 60_000,
        )
      : null;
  if (!start || !end) return null;
  if (end <= start) {
    return { start, end: new Date(start.getTime() + 86400000) };
  }
  return { start, end };
}

function pctToMs(pct: number, min: Date, span: number) {
  return min.getTime() + (pct / 100) * span;
}

function msToIso(ms: number) {
  return new Date(ms).toISOString();
}

export default function GanttPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [deps, setDeps] = useState<TaskDependency[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<Zoom>("week");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [predPick, setPredPick] = useState("");
  const trackRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dragRef = useRef<{
    taskId: string;
    mode: "move" | "resize";
    startX: number;
    origLeft: number;
    origWidth: number;
    span: number;
    min: number;
  } | null>(null);

  const load = useCallback(async (pid: string) => {
    if (!pid) {
      setTasks([]);
      setDeps([]);
      return;
    }
    try {
      const [taskRows, depRows] = await Promise.all([
        api.tasks.list({ projectId: pid }),
        api.dependencies.list({ projectId: pid }),
      ]);
      setTasks(taskRows.filter((t) => !t.archived && t.status !== "cancelled"));
      setDeps(depRows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, []);

  useEffect(() => {
    void api.projects
      .list()
      .then((rows) => {
        const active = rows.filter((p) => !p.archived);
        setProjects(active);
        if (active[0] && !projectId) setProjectId(active[0].id);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed"));
  }, []);

  useEffect(() => {
    void load(projectId);
  }, [projectId, load]);

  const range = useMemo(() => {
    const pad = rangePaddingDays(zoom);
    const now = new Date();
    let min = addDays(startOfDay(now), -pad.before);
    let max = addDays(startOfDay(now), pad.after);

    for (const t of tasks) {
      const w = taskWindow(t);
      if (!w) continue;
      if (w.start < min) min = startOfDay(w.start);
      if (w.end > max) max = startOfDay(addDays(w.end, 1));
    }
    return { min, max };
  }, [tasks, zoom]);

  const spanMs = Math.max(1, range.max.getTime() - range.min.getTime());

  const bars: Bar[] = useMemo(() => {
    return tasks
      .map((task, rowIndex) => {
        const w = taskWindow(task);
        if (!w) return null;
        const leftPct =
          ((w.start.getTime() - range.min.getTime()) / spanMs) * 100;
        const widthPct = Math.max(
          1.2,
          ((w.end.getTime() - w.start.getTime()) / spanMs) * 100,
        );
        return {
          task,
          start: w.start,
          end: w.end,
          leftPct,
          widthPct,
          rowIndex,
        };
      })
      .filter((b): b is Bar => !!b);
  }, [tasks, range, spanMs]);

  const barById = useMemo(() => {
    const m = new Map<string, Bar>();
    for (const b of bars) m.set(b.task.id, b);
    return m;
  }, [bars]);

  const ticks = useMemo(() => {
    const out: Date[] = [];
    const step = tickStepDays(zoom);
    const d = new Date(range.min);
    while (d <= range.max) {
      out.push(new Date(d));
      d.setDate(d.getDate() + step);
    }
    return out;
  }, [range, zoom]);

  const todayPct = useMemo(() => {
    const now = Date.now();
    if (now < range.min.getTime() || now > range.max.getTime()) return null;
    return ((now - range.min.getTime()) / spanMs) * 100;
  }, [range, spanMs]);

  const selected = selectedId
    ? tasks.find((t) => t.id === selectedId) ?? null
    : null;

  const selectedPreds = useMemo(
    () => deps.filter((d) => d.successorId === selectedId),
    [deps, selectedId],
  );

  async function patchDates(
    taskId: string,
    earliestStart: string,
    dueAt: string,
  ) {
    const prev = tasks;
    setTasks((list) =>
      list.map((t) =>
        t.id === taskId ? { ...t, earliestStart, dueAt } : t,
      ),
    );
    try {
      const updated = await api.tasks.update(taskId, {
        earliestStart,
        dueAt,
      });
      setTasks((list) => list.map((t) => (t.id === updated.id ? updated : t)));
    } catch (e) {
      setTasks(prev);
      setError(e instanceof Error ? e.message : "Update failed");
    }
  }

  const dragHandlersRef = useRef<{
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent) => void;
  } | null>(null);

  function datesFromDrag(
    drag: NonNullable<typeof dragRef.current>,
    clientX: number,
  ): { earliestStart: string; dueAt: string } {
    const track = trackRefs.current.get(drag.taskId);
    const trackW = track?.getBoundingClientRect().width || 1;
    const dxPct = ((clientX - drag.startX) / trackW) * 100;
    if (drag.mode === "move") {
      const left = drag.origLeft + dxPct;
      return {
        earliestStart: msToIso(pctToMs(left, new Date(drag.min), drag.span)),
        dueAt: msToIso(
          pctToMs(left + drag.origWidth, new Date(drag.min), drag.span),
        ),
      };
    }
    const width = Math.max(1.2, drag.origWidth + dxPct);
    return {
      earliestStart: msToIso(
        pctToMs(drag.origLeft, new Date(drag.min), drag.span),
      ),
      dueAt: msToIso(
        pctToMs(drag.origLeft + width, new Date(drag.min), drag.span),
      ),
    };
  }

  function clearDragListeners() {
    const h = dragHandlersRef.current;
    if (!h) return;
    window.removeEventListener("pointermove", h.move);
    window.removeEventListener("pointerup", h.up);
    window.removeEventListener("pointercancel", h.up);
    dragHandlersRef.current = null;
  }

  useEffect(() => () => clearDragListeners(), []);

  function endDrag(clientX: number) {
    const drag = dragRef.current;
    if (!drag) return;
    const next = datesFromDrag(drag, clientX);
    dragRef.current = null;
    clearDragListeners();
    void patchDates(drag.taskId, next.earliestStart, next.dueAt);
  }

  function onBarPointerDown(
    e: ReactPointerEvent,
    bar: Bar,
    mode: "move" | "resize",
  ) {
    e.preventDefault();
    e.stopPropagation();
    clearDragListeners();
    dragRef.current = {
      taskId: bar.task.id,
      mode,
      startX: e.clientX,
      origLeft: bar.leftPct,
      origWidth: bar.widthPct,
      span: spanMs,
      min: range.min.getTime(),
    };
    setSelectedId(bar.task.id);

    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const next = datesFromDrag(d, ev.clientX);
      setTasks((list) =>
        list.map((t) =>
          t.id === d.taskId
            ? {
                ...t,
                earliestStart: next.earliestStart,
                dueAt: next.dueAt,
              }
            : t,
        ),
      );
    };
    const up = (ev: PointerEvent) => endDrag(ev.clientX);
    dragHandlersRef.current = { move, up };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  async function addDependency() {
    if (!selectedId || !predPick) return;
    try {
      const created = await api.dependencies.create({
        predecessorId: predPick,
        successorId: selectedId,
      });
      setDeps((list) =>
        list.some((d) => d.id === created.id) ? list : [...list, created],
      );
      setPredPick("");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to link");
    }
  }

  async function removeDependency(id: string) {
    try {
      await api.dependencies.remove(id);
      setDeps((list) => list.filter((d) => d.id !== id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to unlink");
    }
  }

  const depLines = useMemo(() => {
    const lines: {
      key: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }[] = [];
    for (const d of deps) {
      const pred = barById.get(d.predecessorId);
      const succ = barById.get(d.successorId);
      if (!pred || !succ) continue;
      const x1 = pred.leftPct + pred.widthPct;
      const y1 = pred.rowIndex * ROW_H + ROW_H / 2;
      const x2 = succ.leftPct;
      const y2 = succ.rowIndex * ROW_H + ROW_H / 2;
      lines.push({ key: d.id, x1, y1, x2, y2 });
    }
    return lines;
  }, [deps, barById]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Gantt / Timeline</h1>
          <p>
            Drag bars to move, drag the right edge to resize. Link predecessors
            on the selected task.
          </p>
        </div>
        <div className="gantt-toolbar">
          <div className="gantt-zoom" role="group" aria-label="Zoom">
            {(["day", "week", "month"] as Zoom[]).map((z) => (
              <button
                key={z}
                type="button"
                className={`btn secondary${zoom === z ? " active" : ""}`}
                onClick={() => setZoom(z)}
              >
                {z[0]!.toUpperCase() + z.slice(1)}
              </button>
            ))}
          </div>
          <select
            className="input"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            aria-label="Project"
          >
            {projects.length === 0 && <option value="">No projects</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <p className="settings-field-error">{error}</p>}

      {!projectId ? (
        <div className="empty">Create a project first.</div>
      ) : bars.length === 0 ? (
        <div className="empty">
          No dated tasks in this project. Set earliest start or due dates on
          tasks.
        </div>
      ) : (
        <div className="gantt">
          <div className="gantt-axis" style={{ paddingLeft: LABEL_W + 12 }}>
            {ticks.map((t) => {
              const left =
                ((t.getTime() - range.min.getTime()) / spanMs) * 100;
              return (
                <span
                  key={t.toISOString()}
                  className="gantt-tick"
                  style={{ left: `${left}%` }}
                >
                  {zoom === "day"
                    ? t.toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })
                    : t.toLocaleDateString()}
                </span>
              );
            })}
          </div>

          <div className="gantt-body">
            <div className="gantt-rows">
              {bars.map((b) => (
                <div key={b.task.id} className="gantt-row">
                  <button
                    type="button"
                    className={`gantt-label${selectedId === b.task.id ? " selected" : ""}`}
                    onClick={() => setSelectedId(b.task.id)}
                    title={b.task.title}
                  >
                    {b.task.title}
                  </button>
                  <div
                    className="gantt-track"
                    ref={(el) => {
                      if (el) trackRefs.current.set(b.task.id, el);
                      else trackRefs.current.delete(b.task.id);
                    }}
                  >
                    {todayPct != null && (
                      <div
                        className="gantt-today"
                        style={{ left: `${todayPct}%` }}
                      />
                    )}
                    <div
                      className={`gantt-bar status-${b.task.status}${selectedId === b.task.id ? " selected" : ""}`}
                      style={{
                        left: `${b.leftPct}%`,
                        width: `${b.widthPct}%`,
                      }}
                      title={`${b.start.toLocaleString()} → ${b.end.toLocaleString()}`}
                      onPointerDown={(e) => onBarPointerDown(e, b, "move")}
                    >
                      <span
                        className="gantt-bar-handle"
                        onPointerDown={(e) => onBarPointerDown(e, b, "resize")}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <svg
              className="gantt-deps"
              style={{
                left: LABEL_W,
                height: bars.length * ROW_H,
              }}
              viewBox={`0 0 100 ${bars.length * ROW_H}`}
              preserveAspectRatio="none"
            >
              {depLines.map((l) => {
                const midX = (l.x1 + l.x2) / 2;
                return (
                  <path
                    key={l.key}
                    className="gantt-dep-line"
                    d={`M ${l.x1} ${l.y1} C ${midX} ${l.y1}, ${midX} ${l.y2}, ${l.x2} ${l.y2}`}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {selected && (
        <div className="gantt-detail panel detail-panel">
          <div className="kanban-drawer-head">
            <strong>{selected.title}</strong>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setSelectedId(null)}
            >
              Close
            </button>
          </div>
          <p className="entity-meta">
            {selected.earliestStart
              ? new Date(selected.earliestStart).toLocaleString()
              : "—"}{" "}
            →{" "}
            {selected.dueAt
              ? new Date(selected.dueAt).toLocaleString()
              : "—"}
          </p>
          <div className="section-label">Predecessors</div>
          {selectedPreds.length === 0 ? (
            <div className="empty">None linked.</div>
          ) : (
            <ul className="gantt-dep-list">
              {selectedPreds.map((d) => {
                const pred = tasks.find((t) => t.id === d.predecessorId);
                return (
                  <li key={d.id}>
                    <span>{pred?.title ?? d.predecessorId}</span>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => void removeDependency(d.id)}
                    >
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="gantt-dep-add">
            <select
              className="input"
              value={predPick}
              onChange={(e) => setPredPick(e.target.value)}
              aria-label="Add predecessor"
            >
              <option value="">Add predecessor…</option>
              {tasks
                .filter(
                  (t) =>
                    t.id !== selected.id &&
                    !selectedPreds.some((d) => d.predecessorId === t.id),
                )
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className="btn secondary"
              disabled={!predPick}
              onClick={() => void addDependency()}
            >
              Link
            </button>
          </div>
        </div>
      )}
    </>
  );
}
