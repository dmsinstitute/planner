import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { DEFAULT_FRANKLIN_ENDPOINT } from "@dms/shared";
import { api } from "../api/client";
import { useContextsQuery } from "../hooks/useContexts";
import { useNotesQuery } from "../hooks/useNotes";
import {
  useProjectQuery,
  useProjectTimelineQuery,
  useUpdateProjectMutation,
} from "../hooks/useProjects";
import { useCreateTaskMutation, useTasksQuery } from "../hooks/useTasks";
import { formatDueDate } from "../lib/dates";

type Tab = "overview" | "machine" | "tasks" | "notes" | "timeline";

export default function ProjectDetailPage() {
  const { projectId = "" } = useParams();
  const projectQuery = useProjectQuery(projectId);
  const tasksQuery = useTasksQuery(
    projectId ? { projectId } : undefined,
  );
  const notesQuery = useNotesQuery(
    projectId ? { projectId } : undefined,
  );
  const timelineQuery = useProjectTimelineQuery(projectId);
  const contextsQuery = useContextsQuery();
  const updateProject = useUpdateProjectMutation();
  const createTask = useCreateTaskMutation();

  const [tab, setTab] = useState<Tab>("overview");
  const [descDraft, setDescDraft] = useState("");
  const [contextDraft, setContextDraft] = useState("");
  const [designIdDraft, setDesignIdDraft] = useState("");
  const [endpointDraft, setEndpointDraft] = useState(DEFAULT_FRANKLIN_ENDPOINT);
  const [taskTitle, setTaskTitle] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [overrideReasons, setOverrideReasons] = useState<Record<string, string>>(
    {},
  );

  const project = projectQuery.data;
  const tasks = tasksQuery.data ?? [];
  const notes = notesQuery.data ?? [];
  const blocks = timelineQuery.data?.planningBlocks ?? [];
  const contexts = contextsQuery.data ?? [];

  const hasFranklinLink = Boolean(project?.franklinDesignId?.trim());
  const isFranklinArea = useMemo(() => {
    if (!project?.contextId) return false;
    return contexts.find((c) => c.id === project.contextId)?.kind === "franklin";
  }, [contexts, project?.contextId]);

  useEffect(() => {
    if (!project) return;
    setDescDraft(project.description ?? "");
    setContextDraft(project.contextId ?? "");
    setDesignIdDraft(project.franklinDesignId ?? "");
    setEndpointDraft(project.franklinEndpoint || DEFAULT_FRANKLIN_ENDPOINT);
  }, [project]);

  async function reload() {
    await Promise.all([
      projectQuery.refetch(),
      tasksQuery.refetch(),
      notesQuery.refetch(),
      timelineQuery.refetch(),
    ]);
  }

  async function saveOverview(e: FormEvent) {
    e.preventDefault();
    if (!project) return;
    await updateProject.mutateAsync({
      id: project.id,
      patch: {
        description: descDraft.trim() || null,
        contextId: contextDraft || null,
        franklinDesignId: designIdDraft.trim() || null,
        franklinEndpoint: endpointDraft.trim() || DEFAULT_FRANKLIN_ENDPOINT,
      },
    });
    await reload();
  }

  async function addTask(e: FormEvent) {
    e.preventDefault();
    if (!project || !taskTitle.trim()) return;
    await createTask.mutateAsync({
      title: taskTitle.trim(),
      projectId: project.id,
    });
    setTaskTitle("");
    await reload();
  }

  async function addNote(e: FormEvent) {
    e.preventDefault();
    if (!project || !noteTitle.trim()) return;
    await api.notes.create({
      title: noteTitle.trim(),
      projectId: project.id,
    });
    setNoteTitle("");
    await reload();
  }

  async function syncFranklin() {
    if (!project) return;
    setSyncBusy(true);
    setSyncMsg(null);
    try {
      if (
        designIdDraft.trim() !== (project.franklinDesignId ?? "") ||
        (endpointDraft.trim() || DEFAULT_FRANKLIN_ENDPOINT) !==
          (project.franklinEndpoint || DEFAULT_FRANKLIN_ENDPOINT)
      ) {
        await updateProject.mutateAsync({
          id: project.id,
          patch: {
            franklinDesignId: designIdDraft.trim() || null,
            franklinEndpoint: endpointDraft.trim() || DEFAULT_FRANKLIN_ENDPOINT,
          },
        });
      }
      const result = await api.projects.franklinSync(project.id);
      setSyncMsg(
        result.skipped
          ? "Unchanged (digest match)."
          : `Synced · ${result.doneCount} done · ${result.openCount} open · ${result.blockedCount} blocked · ${result.vacuousCount} vacuous`,
      );
      await reload();
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncBusy(false);
    }
  }

  if (projectQuery.isLoading) {
    return <div className="empty">Loading project…</div>;
  }
  if (!project) {
    return (
      <div className="empty">
        Project not found. <Link to="/projects">Back</Link>
      </div>
    );
  }

  const openTasks = tasks.filter((t) => t.status !== "completed" && !t.archived);
  const completedTasks = tasks.filter(
    (t) => t.status === "completed" && !t.archived,
  );
  const activeTasks = tasks.filter((t) => !t.archived);
  const progressPercent =
    activeTasks.length > 0
      ? Math.round((100 * completedTasks.length) / activeTasks.length)
      : 0;
  const generated = tasks.filter((t) => t.source === "generated");
  const manual = tasks.filter((t) => t.source !== "generated");
  const openGenerated = generated.filter(
    (t) =>
      !t.manualOverride &&
      (t.franklinState === "open" ||
        t.franklinState === "blocked" ||
        t.franklinState === "stale" ||
        (t.status !== "completed" && !t.franklinState)),
  );
  const machineComplete =
    Boolean(project.franklinFabReady) &&
    openGenerated.length === 0 &&
    generated.every(
      (t) =>
        t.manualOverride ||
        t.franklinState === "done" ||
        t.status === "completed",
    ) &&
    !generated.some((t) => t.franklinState === "blocked");

  const tabs: Array<[Tab, string]> = [
    ["overview", "Overview"],
    ...(hasFranklinLink || isFranklinArea
      ? ([["machine", "Machine plan"]] as Array<[Tab, string]>)
      : []),
    ["tasks", "Tasks"],
    ["notes", "Notes"],
    ["timeline", "Timeline"],
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <p className="breadcrumb">
            <Link to="/projects">Projects</Link>
            {" / "}
            {project.name}
          </p>
          <h1>{project.name}</h1>
          <p>
            {project.status}
            {project.targetDate
              ? ` · Target ${new Date(project.targetDate).toLocaleDateString()}`
              : ""}
            {activeTasks.length > 0
              ? ` · ${progressPercent}% complete (${completedTasks.length}/${activeTasks.length})`
              : ""}
            {project.franklinLastSyncAt
              ? ` · Franklin sync ${new Date(project.franklinLastSyncAt).toLocaleString()}`
              : ""}
          </p>
          {activeTasks.length > 0 && (
            <div className="project-progress project-progress-detail">
              <div
                className="project-progress-bar"
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span style={{ width: `${progressPercent}%` }} />
              </div>
            </div>
          )}
        </div>
        <div className="cal-toolbar">
          {!project.archived && (
            <button
              className="btn secondary"
              type="button"
              onClick={async () => {
                await api.projects.archive(project.id);
                await reload();
              }}
            >
              Archive
            </button>
          )}
          {project.status !== "completed" && (
            <button
              className="btn secondary"
              type="button"
              onClick={async () => {
                try {
                  await api.projects.complete(project.id);
                  await reload();
                } catch (err) {
                  setSyncMsg(
                    err instanceof Error ? err.message : "Cannot complete",
                  );
                }
              }}
            >
              Complete
            </button>
          )}
        </div>
      </div>

      <div className="tab-bar" role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <form className="panel detail-panel" onSubmit={(e) => void saveOverview(e)}>
          <div className="form-grid">
            <div className="field">
              <label>Description</label>
              <textarea
                className="input"
                rows={5}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                placeholder="What is this project for?"
              />
            </div>
            <label className="field">
              <span>Life area</span>
              <select
                className="input"
                value={contextDraft}
                onChange={(e) => setContextDraft(e.target.value)}
              >
                <option value="">None</option>
                {contexts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.kind === "job"
                      ? `Job · ${c.name}`
                      : c.kind === "franklin"
                        ? "Franklin"
                        : c.name}
                  </option>
                ))}
              </select>
            </label>
            {(isFranklinArea ||
              contexts.find((c) => c.id === contextDraft)?.kind === "franklin" ||
              hasFranklinLink) && (
              <>
                <label className="field">
                  <span>Franklin design id</span>
                  <input
                    className="input"
                    value={designIdDraft}
                    onChange={(e) => setDesignIdDraft(e.target.value)}
                    placeholder="e.g. fqd1_kestrel"
                  />
                </label>
                <label className="field">
                  <span>Franklin endpoint</span>
                  <input
                    className="input"
                    value={endpointDraft}
                    onChange={(e) => setEndpointDraft(e.target.value)}
                    placeholder={DEFAULT_FRANKLIN_ENDPOINT}
                  />
                </label>
              </>
            )}
            <div className="meta-grid">
              <div>
                <div className="section-label">Open tasks</div>
                <div className="stat">{openTasks.length}</div>
              </div>
              <div>
                <div className="section-label">Notes</div>
                <div className="stat">{notes.length}</div>
              </div>
              <div>
                <div className="section-label">Blocks</div>
                <div className="stat">{blocks.length}</div>
              </div>
            </div>
          </div>
          <div className="modal-actions">
            <button className="btn" type="submit">
              Save
            </button>
          </div>
        </form>
      )}

      {tab === "machine" && (
        <div className="detail-panel machine-plan">
          <div className="panel machine-plan-link">
            <div className="form-grid">
              <label className="field">
                <span>Design id</span>
                <input
                  className="input"
                  value={designIdDraft}
                  onChange={(e) => setDesignIdDraft(e.target.value)}
                  placeholder="e.g. fqd1_kestrel"
                />
              </label>
              <label className="field">
                <span>Endpoint</span>
                <input
                  className="input"
                  value={endpointDraft}
                  onChange={(e) => setEndpointDraft(e.target.value)}
                />
              </label>
            </div>
            <div className="machine-plan-actions">
              <button
                className="btn"
                type="button"
                disabled={syncBusy || !designIdDraft.trim()}
                onClick={() => void syncFranklin()}
              >
                {syncBusy ? "Syncing…" : "Sync from Franklin"}
              </button>
              {project.franklinFabReady != null && (
                <span
                  className={`machine-badge ${project.franklinFabReady ? "ok" : "warn"}`}
                >
                  fab_ready: {String(project.franklinFabReady)}
                </span>
              )}
            </div>
            {syncMsg && <p className="machine-sync-msg">{syncMsg}</p>}
            {project.franklinAcceptance && (
              <p className="muted">{project.franklinAcceptance}</p>
            )}
          </div>

          {machineComplete ? (
            <div className="machine-complete-banner">
              Machine complete — fab ready, no vacuous or open generated gates.
            </div>
          ) : hasFranklinLink ? (
            <div className="machine-incomplete-banner">
              Not machine-complete — generated gates still open, blocked, or
              vacuous (manual overrides do not count as complete).
            </div>
          ) : (
            <div className="empty">
              Set a Franklin design id and sync to populate gate tasks.
            </div>
          )}

          {generated.length > 0 && (
            <section className="machine-section">
              <h2 className="section-label">Generated gates</h2>
              <div className="task-list">
                {generated.map((task) => {
                  const state = task.franklinState ?? task.status;
                  const canComplete =
                    task.manualOverride || task.status === "completed";
                  return (
                    <div
                      className={`task-row machine-gate ${state === "blocked" ? "is-blocked" : ""} ${task.manualOverride ? "is-override" : ""}`}
                      key={task.id}
                    >
                      <button
                        type="button"
                        className={`check ${task.status === "completed" ? "done" : ""}`}
                        aria-label="Complete"
                        disabled={!canComplete && task.status !== "completed"}
                        title={
                          canComplete
                            ? undefined
                            : "Generated gates close via Franklin sync or override"
                        }
                        onClick={async () => {
                          if (task.status === "completed") {
                            await api.tasks.reopen(task.id);
                          } else if (task.manualOverride) {
                            await api.tasks.complete(task.id);
                          }
                          await reload();
                        }}
                      />
                      <div className="machine-gate-body">
                        <div className="task-title">
                          <span className="source-badge generated">generated</span>
                          {task.gateId && (
                            <code className="gate-id">{task.gateId}</code>
                          )}{" "}
                          {task.title}
                          {task.manualOverride && (
                            <span className="source-badge override">override</span>
                          )}
                        </div>
                        <div className="task-meta">
                          {state}
                          {task.blocker ? ` · blocker: ${task.blocker}` : ""}
                        </div>
                        {task.nextAction && (
                          <div className="task-meta next-action">
                            Next: {task.nextAction}
                          </div>
                        )}
                        {!task.manualOverride && task.status !== "completed" && (
                          <div className="override-row">
                            <input
                              className="input"
                              placeholder="Override reason…"
                              value={overrideReasons[task.id] ?? ""}
                              onChange={(e) =>
                                setOverrideReasons((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
                                }))
                              }
                            />
                            <button
                              className="btn secondary"
                              type="button"
                              disabled={!(overrideReasons[task.id] ?? "").trim()}
                              onClick={async () => {
                                const reason = (
                                  overrideReasons[task.id] ?? ""
                                ).trim();
                                if (!reason) return;
                                await api.tasks.override(task.id, reason);
                                setOverrideReasons((prev) => {
                                  const next = { ...prev };
                                  delete next[task.id];
                                  return next;
                                });
                                await reload();
                              }}
                            >
                              Override
                            </button>
                          </div>
                        )}
                        {task.manualOverrideReason && (
                          <div className="task-meta">
                            Override: {task.manualOverrideReason}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="machine-section">
            <h2 className="section-label">Manual tasks</h2>
            <form className="quick-add" onSubmit={(e) => void addTask(e)}>
              <input
                className="input"
                placeholder="Add a manual task…"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
              />
              <button className="btn" type="submit">
                Add
              </button>
            </form>
            {manual.length === 0 ? (
              <div className="empty">No manual tasks yet.</div>
            ) : (
              <div className="task-list">
                {manual.map((task) => (
                  <div className="task-row machine-manual" key={task.id}>
                    <button
                      type="button"
                      className={`check ${task.status === "completed" ? "done" : ""}`}
                      aria-label="Complete"
                      onClick={async () => {
                        if (task.status === "completed") {
                          await api.tasks.reopen(task.id);
                        } else {
                          await api.tasks.complete(task.id);
                        }
                        await reload();
                      }}
                    />
                    <div>
                      <div className="task-title">
                        <span className="source-badge manual">manual</span>
                        {task.title}
                      </div>
                      <div className="task-meta">{task.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "tasks" && (
        <div className="detail-panel">
          <form className="quick-add" onSubmit={(e) => void addTask(e)}>
            <input
              className="input"
              placeholder="Add a task to this project…"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
            />
            <button className="btn" type="submit">
              Add
            </button>
          </form>
          {tasks.length === 0 ? (
            <div className="empty">No tasks on this project yet.</div>
          ) : (
            <div className="task-list">
              {tasks.map((task) => {
                const generatedTask = task.source === "generated";
                const canToggle =
                  !generatedTask ||
                  task.manualOverride ||
                  task.status === "completed";
                return (
                  <div className="task-row" key={task.id}>
                    <button
                      type="button"
                      className={`check ${task.status === "completed" ? "done" : ""}`}
                      aria-label="Complete"
                      disabled={!canToggle && task.status !== "completed"}
                      onClick={async () => {
                        if (task.status === "completed") {
                          await api.tasks.reopen(task.id);
                        } else if (canToggle) {
                          await api.tasks.complete(task.id);
                        }
                        await reload();
                      }}
                    />
                    <div>
                      <div className="task-title">
                        <span className={`priority p${task.priority}`} />
                        {generatedTask && (
                          <span className="source-badge generated">
                            generated
                          </span>
                        )}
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
                        {task.franklinState ?? task.status}
                        {task.blocker ? ` · ${task.blocker}` : ""}
                        {task.archived ? " · archived" : ""}
                        {formatDueDate(task.dueAt)
                          ? ` · due ${formatDueDate(task.dueAt)}`
                          : ""}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === "notes" && (
        <div className="detail-panel">
          <form className="quick-add" onSubmit={(e) => void addNote(e)}>
            <input
              className="input"
              placeholder="New note title…"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
            />
            <button className="btn" type="submit">
              Create
            </button>
          </form>
          {notes.length === 0 ? (
            <div className="empty">No notes linked to this project.</div>
          ) : (
            <div className="entity-list">
              {notes.map((n) => (
                <Link key={n.id} to={`/notes/${n.id}`} className="entity-row">
                  <div>
                    <div className="entity-title">{n.title}</div>
                    <div className="entity-meta">
                      Updated {new Date(n.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <span className="entity-chevron" aria-hidden>
                    →
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "timeline" && (
        <div className="detail-panel panel">
          <ProjectVisualTimeline
            project={project}
            blocks={blocks}
            tasks={tasks}
          />
        </div>
      )}
    </>
  );
}

function ProjectVisualTimeline({
  project,
  blocks,
  tasks,
}: {
  project: NonNullable<ReturnType<typeof useProjectQuery>["data"]>;
  blocks: import("@dms/shared").PlanningBlock[];
  tasks: import("@dms/shared").Task[];
}) {
  const range = useMemo(() => {
    const times: number[] = [];
    if (project.startDate) times.push(new Date(project.startDate).getTime());
    if (project.targetDate) times.push(new Date(project.targetDate).getTime());
    for (const b of blocks) {
      times.push(new Date(b.startTime).getTime());
      times.push(new Date(b.endTime).getTime());
    }
    if (times.length === 0) {
      const now = Date.now();
      return { t0: now - 3 * 86400000, t1: now + 11 * 86400000 };
    }
    const min = Math.min(...times);
    const max = Math.max(...times);
    const pad = Math.max((max - min) * 0.08, 86400000);
    return { t0: min - pad, t1: max + pad };
  }, [project.startDate, project.targetDate, blocks]);

  const span = Math.max(range.t1 - range.t0, 1);
  const pct = (iso: string) =>
    Math.min(100, Math.max(0, ((new Date(iso).getTime() - range.t0) / span) * 100));
  const todayPct = Math.min(
    100,
    Math.max(0, ((Date.now() - range.t0) / span) * 100),
  );

  if (blocks.length === 0 && !project.startDate && !project.targetDate) {
    return (
      <div className="empty">
        No planning blocks yet. Schedule project tasks in Planner, or set start /
        target dates on the project.
      </div>
    );
  }

  return (
    <div className="project-visual-timeline">
      <div className="project-visual-track" aria-hidden>
        <span
          className="project-visual-today"
          style={{ left: `${todayPct}%` }}
          title="Today"
        />
        {project.startDate && (
          <span
            className="project-visual-marker start"
            style={{ left: `${pct(project.startDate)}%` }}
            title="Start"
          />
        )}
        {project.targetDate && (
          <span
            className="project-visual-marker target"
            style={{ left: `${pct(project.targetDate)}%` }}
            title="Target"
          />
        )}
        {blocks.map((b) => {
          const left = pct(b.startTime);
          const right = pct(b.endTime);
          const width = Math.max(right - left, 0.8);
          const task = tasks.find((t) => t.id === b.taskId);
          return (
            <span
              key={b.id}
              className={`project-visual-block${b.status === "completed" ? " done" : ""}`}
              style={{ left: `${left}%`, width: `${width}%` }}
              title={task?.title ?? "Block"}
            />
          );
        })}
      </div>
      <div className="project-visual-legend">
        <span>Today</span>
        {project.startDate && (
          <span>Start {new Date(project.startDate).toLocaleDateString()}</span>
        )}
        {project.targetDate && (
          <span>Target {new Date(project.targetDate).toLocaleDateString()}</span>
        )}
      </div>
      {blocks.length === 0 ? (
        <div className="empty" style={{ marginTop: 12 }}>
          No scheduled blocks yet.
        </div>
      ) : (
        <div className="timeline-list" style={{ marginTop: 16 }}>
          {blocks.map((b) => {
            const task = tasks.find((t) => t.id === b.taskId);
            return (
              <div className="timeline-row" key={b.id}>
                <div className="timeline-when">
                  {new Date(b.startTime).toLocaleString()}
                  {" → "}
                  {new Date(b.endTime).toLocaleString()}
                </div>
                <div className="timeline-title">
                  {task?.title ?? "Planning block"}
                  {b.status === "completed" ? " · done" : ""}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
