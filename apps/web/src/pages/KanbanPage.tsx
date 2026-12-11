import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  Folder,
  KanbanColumnPrefs,
  KanbanPrefs,
  Priority,
  Project,
  Task,
  TaskStatus,
} from "@dms/shared";
import { api } from "../api/client";
import { usePhoneUi } from "../hooks/useCompactUi";
import { useModules } from "../lib/modules";

const DEFAULT_COLUMNS: KanbanColumnPrefs[] = [
  { id: "col_todo", status: "todo", label: "To do", wipLimit: null, sortOrder: 0 },
  {
    id: "col_in_progress",
    status: "in_progress",
    label: "In progress",
    wipLimit: null,
    sortOrder: 1,
  },
  {
    id: "col_waiting",
    status: "waiting",
    label: "Waiting",
    wipLimit: null,
    sortOrder: 2,
  },
  {
    id: "col_completed",
    status: "completed",
    label: "Done",
    wipLimit: null,
    sortOrder: 3,
  },
];

type WipMode = "off" | "warn" | "block";

function columnsFromPrefs(prefs: KanbanPrefs | null | undefined): KanbanColumnPrefs[] {
  const cols = prefs?.columns;
  if (!cols || cols.length === 0) return DEFAULT_COLUMNS.map((c) => ({ ...c }));
  return [...cols].sort((a, b) => a.sortOrder - b.sortOrder);
}

function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocal(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export default function KanbanPage() {
  const phone = usePhoneUi();
  const { settings, updateSettings } = useModules();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [swimlanes, setSwimlanes] = useState(false);
  const [wipMode, setWipMode] = useState<WipMode>("warn");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingCol, setEditingCol] = useState<string | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [activeCol, setActiveCol] = useState<TaskStatus>("todo");

  const columns = useMemo(
    () => columnsFromPrefs(settings.kanbanPrefs),
    [settings.kanbanPrefs],
  );

  const load = useCallback(async () => {
    try {
      const [taskRows, projectRows, folderRows] = await Promise.all([
        api.tasks.list(
          projectFilter
            ? { projectId: projectFilter }
            : folderFilter
              ? { folderId: folderFilter }
              : undefined,
        ),
        api.projects.list(),
        api.folders.list({ kind: "task" }),
      ]);
      setTasks(taskRows.filter((t) => !t.archived && t.status !== "cancelled"));
      setProjects(projectRows.filter((p) => !p.archived));
      setFolders(folderRows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, [projectFilter, folderFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    let list = tasks;
    if (projectFilter) list = list.filter((t) => t.projectId === projectFilter);
    if (folderFilter) list = list.filter((t) => t.folderId === folderFilter);
    return list;
  }, [tasks, projectFilter, folderFilter]);

  const projectName = useCallback(
    (id: string | null) =>
      id ? (projects.find((p) => p.id === id)?.name ?? "Project") : "No project",
    [projects],
  );

  const swimlaneKeys = useMemo(() => {
    if (!swimlanes || phone) return [null as string | null];
    const keys = new Set<string | null>();
    for (const t of filtered) keys.add(t.projectId);
    if (keys.size === 0) keys.add(null);
    return Array.from(keys).sort((a, b) =>
      projectName(a).localeCompare(projectName(b)),
    );
  }, [swimlanes, phone, filtered, projectName]);

  const byStatusLane = useMemo(() => {
    const map: Record<string, Record<string, Task[]>> = {};
    for (const lane of swimlaneKeys) {
      const laneKey = lane ?? "__none__";
      map[laneKey] = {};
      for (const col of columns) map[laneKey][col.status] = [];
    }
    for (const t of filtered) {
      const laneKey =
        swimlanes && !phone ? (t.projectId ?? "__none__") : "__none__";
      if (!map[laneKey]) {
        map[laneKey] = {};
        for (const col of columns) map[laneKey][col.status] = [];
      }
      if (!map[laneKey][t.status]) continue;
      map[laneKey][t.status].push(t);
    }
    for (const laneKey of Object.keys(map)) {
      for (const col of columns) {
        map[laneKey][col.status]?.sort((a, b) => a.sortOrder - b.sortOrder);
      }
    }
    return map;
  }, [filtered, columns, swimlanes, phone, swimlaneKeys]);

  const selected = selectedId
    ? filtered.find((t) => t.id === selectedId) ??
      tasks.find((t) => t.id === selectedId) ??
      null
    : null;

  const statusCount = useCallback(
    (status: TaskStatus) =>
      filtered.filter((t) => t.status === status).length,
    [filtered],
  );

  async function persistPrefs(nextColumns: KanbanColumnPrefs[]) {
    setSavingPrefs(true);
    try {
      const ordered = nextColumns.map((c, i) => ({ ...c, sortOrder: i }));
      await updateSettings({ kanbanPrefs: { columns: ordered } });
      setHint("Column prefs saved");
      setTimeout(() => setHint(null), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save prefs");
    } finally {
      setSavingPrefs(false);
    }
  }

  function updateColumn(
    colId: string,
    patch: Partial<Pick<KanbanColumnPrefs, "label" | "wipLimit">>,
  ) {
    const next = columns.map((c) => (c.id === colId ? { ...c, ...patch } : c));
    void persistPrefs(next);
  }

  function moveColumn(colId: string, dir: -1 | 1) {
    const idx = columns.findIndex((c) => c.id === colId);
    if (idx < 0) return;
    const j = idx + dir;
    if (j < 0 || j >= columns.length) return;
    const next = [...columns];
    const tmp = next[idx]!;
    next[idx] = next[j]!;
    next[j] = tmp;
    void persistPrefs(next);
  }

  function wipExceeded(
    col: KanbanColumnPrefs,
    laneKey: string,
    movingTaskId: string,
  ): boolean {
    if (!col.wipLimit || wipMode === "off") return false;
    const list = byStatusLane[laneKey]?.[col.status] ?? [];
    const alreadyIn = list.some((t) => t.id === movingTaskId);
    if (alreadyIn) return false;
    return list.length >= col.wipLimit;
  }

  async function moveTask(
    taskId: string,
    status: TaskStatus,
    laneKey = "__none__",
    insertIndex?: number,
  ) {
    const col = columns.find((c) => c.status === status);
    if (col && wipExceeded(col, laneKey, taskId)) {
      if (wipMode === "block") {
        setError(`WIP limit reached for “${col.label}” (${col.wipLimit})`);
        return;
      }
      if (wipMode === "warn") {
        setHint(`WIP warning: “${col.label}” is at limit (${col.wipLimit})`);
        setTimeout(() => setHint(null), 3000);
      }
    }

    const laneTasks = (byStatusLane[laneKey]?.[status] ?? []).filter(
      (t) => t.id !== taskId,
    );
    const moving = tasks.find((t) => t.id === taskId);
    if (!moving) return;

    const idx =
      insertIndex === undefined
        ? laneTasks.length
        : Math.max(0, Math.min(insertIndex, laneTasks.length));
    const reordered = [
      ...laneTasks.slice(0, idx),
      { ...moving, status },
      ...laneTasks.slice(idx),
    ];

    const prev = tasks;
    setTasks((list) =>
      list.map((t) => {
        const pos = reordered.findIndex((r) => r.id === t.id);
        if (pos >= 0) return { ...t, status, sortOrder: pos };
        return t;
      }),
    );

    try {
      await Promise.all(
        reordered.map((t, sortOrder) =>
          api.tasks.update(t.id, {
            status: t.id === taskId ? status : undefined,
            sortOrder,
          }),
        ),
      );
      const refreshed = await api.tasks.list(
        projectFilter
          ? { projectId: projectFilter }
          : folderFilter
            ? { folderId: folderFilter }
            : undefined,
      );
      setTasks(refreshed.filter((t) => !t.archived && t.status !== "cancelled"));
      setError(null);
      if (phone) setActiveCol(status);
    } catch (e) {
      setTasks(prev);
      setError(e instanceof Error ? e.message : "Update failed");
    }
  }

  async function saveSelected(patch: Partial<{
    title: string;
    status: TaskStatus;
    priority: Priority;
    dueAt: string | null;
    estimatedMinutes: number | null;
    description: string | null;
  }>) {
    if (!selected) return;
    try {
      const updated = await api.tasks.update(selected.id, patch);
      setTasks((list) => list.map((t) => (t.id === updated.id ? updated : t)));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    }
  }

  const visibleColumns = phone
    ? columns.filter((c) => c.status === activeCol)
    : columns;

  function renderColumn(
    col: KanbanColumnPrefs,
    laneKey: string,
    laneTasks: Task[],
  ) {
    const count = laneTasks.length;
    const atLimit = !!col.wipLimit && count >= col.wipLimit;
    const isDrop = dropTarget === `${laneKey}:${col.status}`;

    return (
      <div
        key={`${laneKey}-${col.id}`}
        className={`kanban-column${dragging ? " drop-ready" : ""}${isDrop ? " drop-highlight" : ""}${atLimit ? " at-wip" : ""}`}
        onDragOver={
          phone
            ? undefined
            : (e) => {
                e.preventDefault();
                setDropTarget(`${laneKey}:${col.status}`);
              }
        }
        onDragLeave={
          phone
            ? undefined
            : () => {
                setDropTarget((cur) =>
                  cur === `${laneKey}:${col.status}` ? null : cur,
                );
              }
        }
        onDrop={
          phone
            ? undefined
            : (e) => {
                e.preventDefault();
                const taskId = e.dataTransfer.getData("text/task-id");
                setDragging(null);
                setDropTarget(null);
                if (taskId) void moveTask(taskId, col.status, laneKey);
              }
        }
      >
        {!phone && (
          <div className="kanban-column-head">
            <div className="kanban-column-title">
              {editingCol === col.id ? (
                <input
                  className="input kanban-label-input"
                  autoFocus
                  defaultValue={col.label}
                  onBlur={(e) => {
                    const label = e.target.value.trim() || col.label;
                    setEditingCol(null);
                    if (label !== col.label) updateColumn(col.id, { label });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setEditingCol(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="kanban-label-btn"
                  onClick={() => setEditingCol(col.id)}
                  title="Edit column label"
                >
                  {col.label}
                </button>
              )}
              <span className="kanban-count">
                {count}
                {col.wipLimit != null ? ` / ${col.wipLimit}` : ""}
              </span>
              {atLimit && <span className="kanban-wip-badge">WIP</span>}
            </div>
            <div className="kanban-column-actions">
              <button
                type="button"
                className="btn ghost kanban-icon-btn"
                aria-label="Move column left"
                onClick={() => moveColumn(col.id, -1)}
              >
                ←
              </button>
              <button
                type="button"
                className="btn ghost kanban-icon-btn"
                aria-label="Move column right"
                onClick={() => moveColumn(col.id, 1)}
              >
                →
              </button>
              <input
                className="input kanban-wip-input"
                type="number"
                min={1}
                placeholder="WIP"
                title="WIP limit"
                defaultValue={col.wipLimit ?? ""}
                key={`${col.id}-wip-${col.wipLimit ?? "none"}`}
                onBlur={(e) => {
                  const raw = e.target.value;
                  const wipLimit =
                    raw === "" ? null : Math.max(1, Number(raw) || 1);
                  if (wipLimit !== (col.wipLimit ?? null)) {
                    updateColumn(col.id, { wipLimit });
                  }
                }}
              />
            </div>
          </div>
        )}
        <div className="kanban-cards">
          {laneTasks.map((t, i) => (
            <div
              key={t.id}
              className={`kanban-card${dragging === t.id ? " dragging" : ""}${selectedId === t.id ? " selected" : ""}`}
              draggable={!phone}
              onDragStart={
                phone
                  ? undefined
                  : (e) => {
                      e.dataTransfer.setData("text/task-id", t.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragging(t.id);
                    }
              }
              onDragEnd={
                phone
                  ? undefined
                  : () => {
                      setDragging(null);
                      setDropTarget(null);
                    }
              }
              onDragOver={
                phone
                  ? undefined
                  : (e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDropTarget(`${laneKey}:${col.status}`);
                    }
              }
              onDrop={
                phone
                  ? undefined
                  : (e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const taskId = e.dataTransfer.getData("text/task-id");
                      setDragging(null);
                      setDropTarget(null);
                      if (taskId) void moveTask(taskId, col.status, laneKey, i);
                    }
              }
              onClick={() => setSelectedId(t.id)}
            >
              <div className="kanban-card-title">
                <span className={`priority p${t.priority}`} />
                {t.title}
              </div>
              <div className="entity-meta">
                {swimlanes && !phone ? null : `${projectName(t.projectId)} · `}
                {t.estimatedMinutes ? `${t.estimatedMinutes}m est` : "No estimate"}
                {t.dueAt
                  ? ` · due ${new Date(t.dueAt).toLocaleDateString()}`
                  : ""}
              </div>
              {phone && (
                <label className="kanban-status-field">
                  <span className="sr-only">Status</span>
                  <select
                    className="input"
                    value={t.status}
                    aria-label={`Status for ${t.title}`}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      void moveTask(t.id, e.target.value as TaskStatus)
                    }
                  >
                    {columns.map((c) => (
                      <option key={c.status} value={c.status}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Kanban</h1>
          <p>
            {phone
              ? "Tap a column tab, change status on cards, or open detail."
              : "Drag cards between columns. Edit labels and WIP in the header."}
          </p>
        </div>
        <button className="btn secondary" type="button" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      <div className="kanban-toolbar">
        <select
          className="input"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          aria-label="Filter by project"
        >
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          className="input"
          value={folderFilter}
          onChange={(e) => setFolderFilter(e.target.value)}
          aria-label="Filter by folder"
        >
          <option value="">All folders</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        {!phone && (
          <label className="kanban-toggle">
            <input
              type="checkbox"
              checked={swimlanes}
              onChange={(e) => setSwimlanes(e.target.checked)}
            />
            Swimlanes by project
          </label>
        )}
        <label className="kanban-toggle">
          WIP
          <select
            className="input"
            value={wipMode}
            onChange={(e) => setWipMode(e.target.value as WipMode)}
            aria-label="WIP enforcement"
          >
            <option value="off">Off</option>
            <option value="warn">Warn</option>
            <option value="block">Block</option>
          </select>
        </label>
        {savingPrefs && <span className="settings-hint">Saving…</span>}
      </div>

      {error && <p className="settings-field-error">{error}</p>}
      {hint && <p className="settings-hint">{hint}</p>}

      {phone && (
        <div className="kanban-phone-tabs" role="tablist" aria-label="Status">
          {columns.map((col) => (
            <button
              key={col.id}
              type="button"
              role="tab"
              aria-selected={activeCol === col.status}
              className={activeCol === col.status ? "active" : ""}
              onClick={() => setActiveCol(col.status)}
            >
              {col.label}
              <span className="kanban-count">{statusCount(col.status)}</span>
            </button>
          ))}
        </div>
      )}

      <div className={`kanban-layout${selected ? " has-drawer" : ""}`}>
        <div className="kanban-board-wrap">
          {swimlanes && !phone ? (
            swimlaneKeys.map((lane) => {
              const laneKey = lane ?? "__none__";
              return (
                <div key={laneKey} className="kanban-swimlane">
                  <div className="kanban-swimlane-head">{projectName(lane)}</div>
                  <div
                    className="kanban-board"
                    style={{
                      gridTemplateColumns: `repeat(${columns.length}, minmax(200px, 1fr))`,
                    }}
                  >
                    {columns.map((col) =>
                      renderColumn(
                        col,
                        laneKey,
                        byStatusLane[laneKey]?.[col.status] ?? [],
                      ),
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div
              className={`kanban-board${phone ? " kanban-board-phone" : ""}`}
              style={
                phone
                  ? undefined
                  : {
                      gridTemplateColumns: `repeat(${columns.length}, minmax(200px, 1fr))`,
                    }
              }
            >
              {visibleColumns.map((col) =>
                renderColumn(
                  col,
                  "__none__",
                  byStatusLane.__none__?.[col.status] ?? [],
                ),
              )}
            </div>
          )}
        </div>

        {selected && (
          <aside className="kanban-drawer panel detail-panel" aria-label="Task detail">
            <div className="kanban-drawer-head">
              <strong>Task detail</strong>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setSelectedId(null)}
              >
                Close
              </button>
            </div>
            <label className="field">
              <span>Title</span>
              <input
                className="input"
                value={selected.title}
                onChange={(e) =>
                  setTasks((list) =>
                    list.map((t) =>
                      t.id === selected.id ? { ...t, title: e.target.value } : t,
                    ),
                  )
                }
                onBlur={(e) =>
                  void saveSelected({
                    title: e.target.value.trim() || selected.title,
                  })
                }
              />
            </label>
            <label className="field">
              <span>Status</span>
              <select
                className="input"
                value={selected.status}
                onChange={(e) =>
                  void saveSelected({ status: e.target.value as TaskStatus })
                }
              >
                {columns.map((c) => (
                  <option key={c.status} value={c.status}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Priority</span>
              <select
                className="input"
                value={selected.priority}
                onChange={(e) =>
                  void saveSelected({
                    priority: Number(e.target.value) as Priority,
                  })
                }
              >
                <option value={1}>1 — Highest</option>
                <option value={2}>2 — High</option>
                <option value={3}>3 — Medium</option>
                <option value={4}>4 — Low</option>
              </select>
            </label>
            <label className="field">
              <span>Due</span>
              <input
                className="input"
                type="datetime-local"
                value={toDatetimeLocal(selected.dueAt)}
                onChange={(e) =>
                  void saveSelected({ dueAt: fromDatetimeLocal(e.target.value) })
                }
              />
            </label>
            <label className="field">
              <span>Estimate (minutes)</span>
              <input
                className="input"
                type="number"
                min={1}
                value={selected.estimatedMinutes ?? ""}
                onChange={(e) => {
                  const raw = e.target.value;
                  void saveSelected({
                    estimatedMinutes:
                      raw === "" ? null : Math.max(1, Number(raw) || 1),
                  });
                }}
              />
            </label>
            <label className="field">
              <span>Description</span>
              <textarea
                className="input"
                rows={5}
                value={selected.description ?? ""}
                onChange={(e) =>
                  setTasks((list) =>
                    list.map((t) =>
                      t.id === selected.id
                        ? { ...t, description: e.target.value }
                        : t,
                    ),
                  )
                }
                onBlur={(e) =>
                  void saveSelected({
                    description: e.target.value.trim() || null,
                  })
                }
              />
            </label>
          </aside>
        )}
      </div>
    </>
  );
}
