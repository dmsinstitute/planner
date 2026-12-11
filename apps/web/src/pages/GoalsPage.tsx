import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Goal, GoalProgress, GoalStatus, Project } from "@dms/shared";
import AreaSwitcher from "../components/AreaSwitcher";
import { api } from "../api/client";
import { useActiveContext } from "../hooks/useContexts";

type GoalWithProgress = Goal & { progress?: GoalProgress };

const STATUSES: GoalStatus[] = ["active", "paused", "completed", "cancelled"];

function toDateInput(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

export default function GoalsPage() {
  const { contexts, contextIdParam, activeId } = useActiveContext();
  const [goals, setGoals] = useState<GoalWithProgress[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editTargetDate, setEditTargetDate] = useState("");
  const [editStatus, setEditStatus] = useState<GoalStatus>("active");
  const [editContextId, setEditContextId] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const listParams = contextIdParam
        ? { contextId: contextIdParam }
        : undefined;
      const [g, p] = await Promise.all([
        api.goals.list(listParams),
        api.projects.list(listParams),
      ]);
      setGoals(g);
      setProjects(p);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, [contextIdParam]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const g = goals.find((x) => x.id === selected);
    if (!g) return;
    setEditName(g.name);
    setEditDescription(g.description ?? "");
    setEditTargetDate(toDateInput(g.targetDate));
    setEditStatus(g.status);
    setEditContextId(g.contextId ?? "");
  }, [selected, goals]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const g = await api.goals.create({
        name: name.trim(),
        contextId: contextIdParam ?? null,
      });
      setName("");
      setSelected(g.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed");
    }
  }

  async function linkProject(projectId: string, goalId: string | null) {
    try {
      await api.projects.update(projectId, { goalId });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Link failed");
    }
  }

  async function saveGoal() {
    if (!selected || !editName.trim()) return;
    setSaving(true);
    try {
      await api.goals.update(selected, {
        name: editName.trim(),
        description: editDescription.trim() ? editDescription.trim() : null,
        targetDate: editTargetDate
          ? new Date(editTargetDate + "T12:00:00").toISOString()
          : null,
        status: editStatus,
        contextId: editContextId || null,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  async function deleteGoal() {
    if (!selected) return;
    const g = goals.find((x) => x.id === selected);
    if (!window.confirm(`Delete goal “${g?.name ?? "goal"}”? Linked projects will be unlinked.`)) {
      return;
    }
    try {
      await api.goals.remove(selected);
      setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  const linked = projects.filter((p) => p.goalId === selected);
  const unlinked = projects.filter((p) => !p.goalId);
  const current = goals.find((g) => g.id === selected);
  const progress = current?.progress;
  const activeLabel =
    activeId === "all"
      ? null
      : contexts.find((c) => c.id === activeId)?.name ?? null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Goals</h1>
          <p>
            Goals sit above projects — link projects to track outcomes.
            {activeLabel ? ` Showing ${activeLabel}.` : ""}
          </p>
        </div>
        <AreaSwitcher />
      </div>

      <form className="quick-add" onSubmit={(e) => void onCreate(e)}>
        <input
          className="input"
          placeholder="New goal…"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn" type="submit" disabled={!name.trim()}>
          Create
        </button>
      </form>
      {error && <p className="settings-field-error">{error}</p>}

      <div className="goals-layout">
        <div className="entity-list">
          {goals.length === 0 ? (
            <div className="empty">No goals yet.</div>
          ) : (
            goals.map((g) => {
              const pct = Math.round((g.progress?.progress ?? 0) * 100);
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`entity-row goals-row${selected === g.id ? " selected" : ""}`}
                  onClick={() => setSelected(g.id)}
                >
                  <div style={{ width: "100%" }}>
                    <div className="entity-title">{g.name}</div>
                    <div className="entity-meta">
                      <span className={`status-badge status-${g.status}`}>
                        {g.status}
                      </span>
                      {` · ${projects.filter((p) => p.goalId === g.id).length} projects · ${pct}%`}
                    </div>
                    <div className="goals-progress">
                      <div
                        className="goals-progress-bar"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="detail-panel">
          {!selected || !current ? (
            <div className="empty">Select a goal to edit and link projects.</div>
          ) : (
            <>
              <div className="cal-toolbar">
                <strong>{current.name}</strong>
                <span className={`status-badge status-${current.status}`}>
                  {current.status}
                </span>
              </div>

              {progress && (
                <div className="goals-progress-detail">
                  <div className="goals-progress">
                    <div
                      className="goals-progress-bar"
                      style={{
                        width: `${Math.round(progress.progress * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="entity-meta">
                    {Math.round(progress.progress * 100)}% ·{" "}
                    {progress.projectsCompleted}/{progress.projectCount} projects ·{" "}
                    {progress.tasksCompleted}/{progress.tasksTotal} tasks
                  </div>
                </div>
              )}

              <div className="form-grid">
                <label className="field">
                  <span>Name</span>
                  <input
                    className="input"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Description</span>
                  <textarea
                    className="input"
                    rows={3}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                </label>
                <div className="form-grid two">
                  <label className="field">
                    <span>Target date</span>
                    <input
                      className="input"
                      type="date"
                      value={editTargetDate}
                      onChange={(e) => setEditTargetDate(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>Status</span>
                    <select
                      className="input"
                      value={editStatus}
                      onChange={(e) =>
                        setEditStatus(e.target.value as GoalStatus)
                      }
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="field">
                  <span>Life area</span>
                  <select
                    className="input"
                    value={editContextId}
                    onChange={(e) => setEditContextId(e.target.value)}
                  >
                    <option value="">None</option>
                    {contexts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.kind === "job" ? `Job · ${c.name}` : c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="row-actions" style={{ marginBottom: 16 }}>
                <button
                  className="btn"
                  type="button"
                  disabled={saving || !editName.trim()}
                  onClick={() => void saveGoal()}
                >
                  Save
                </button>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => void deleteGoal()}
                >
                  Delete
                </button>
              </div>

              <div className="section-label">Linked projects</div>
              {linked.length === 0 ? (
                <div className="empty">None linked yet.</div>
              ) : (
                <div className="entity-list">
                  {linked.map((p) => (
                    <div key={p.id} className="entity-row">
                      <div>
                        <div className="entity-title">{p.name}</div>
                        <div className="entity-meta">
                          <span className={`status-badge status-${p.status}`}>
                            {p.status}
                          </span>
                        </div>
                      </div>
                      <button
                        className="btn ghost"
                        type="button"
                        onClick={() => void linkProject(p.id, null)}
                      >
                        Unlink
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="section-label">Link a project</div>
              {unlinked.length === 0 ? (
                <div className="empty">All projects are linked.</div>
              ) : (
                <div className="entity-list">
                  {unlinked.map((p) => (
                    <div key={p.id} className="entity-row">
                      <div className="entity-title">{p.name}</div>
                      <button
                        className="btn secondary"
                        type="button"
                        onClick={() => void linkProject(p.id, selected)}
                      >
                        Link
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
