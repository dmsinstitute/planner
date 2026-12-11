import { useCallback, useEffect, useState } from "react";
import type { Task, TimeEntry } from "@dms/shared";
import { api } from "../api/client";

type SummaryRow = {
  taskId: string;
  title: string;
  status: string;
  estimatedMinutes: number | null;
  actualMinutes: number;
  timerStartedAt: string | null;
  runningMinutes: number;
};

type EnrichedEntry = TimeEntry & {
  taskTitle: string;
  projectId: string | null;
  projectName: string | null;
};

type ReportRow = { key: string; label: string; minutes: number };
type ReportGroup = "day" | "week" | "project";

export default function TimeTrackingPage() {
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [entries, setEntries] = useState<EnrichedEntry[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editMinutes, setEditMinutes] = useState("");
  const [editNote, setEditNote] = useState("");
  const [reportGroup, setReportGroup] = useState<ReportGroup>("day");
  const [reportRows, setReportRows] = useState<ReportRow[]>([]);
  const [reportTotal, setReportTotal] = useState(0);

  const load = useCallback(async () => {
    try {
      const [s, e, t, report] = await Promise.all([
        api.time.summary(),
        api.time.entries(),
        api.tasks.list({ list: "unscheduled" }).catch(() => api.tasks.list()),
        api.time.report({ groupBy: reportGroup }),
      ]);
      setSummary(s);
      setEntries(e);
      setTasks(t.filter((x) => !x.archived && x.status !== "completed"));
      setReportRows(report.rows);
      setReportTotal(report.totalMinutes);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    }
  }, [reportGroup]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(id);
  }, [load]);

  async function start(taskId: string) {
    setBusy(true);
    try {
      await api.time.start(taskId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Start failed");
    } finally {
      setBusy(false);
    }
  }

  async function stop(taskId?: string) {
    setBusy(true);
    try {
      await api.time.stop(taskId ? { taskId } : undefined);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stop failed");
    } finally {
      setBusy(false);
    }
  }

  function beginEdit(entry: EnrichedEntry) {
    setEditingId(entry.id);
    setEditMinutes(String(entry.minutes));
    setEditNote(entry.note ?? "");
  }

  async function saveEdit(entryId: string) {
    const minutes = Number.parseInt(editMinutes, 10);
    if (!Number.isFinite(minutes) || minutes < 0) {
      setError("Minutes must be a non-negative integer");
      return;
    }
    setBusy(true);
    try {
      await api.time.updateEntry(entryId, {
        minutes,
        note: editNote.trim() ? editNote.trim() : null,
      });
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry(entryId: string) {
    if (!window.confirm("Delete this time entry?")) return;
    setBusy(true);
    try {
      await api.time.removeEntry(entryId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  const running = summary.filter((r) => r.timerStartedAt);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Time Tracking</h1>
          <p>Start/stop timers and compare actual vs estimated minutes.</p>
        </div>
        {running.length > 0 && (
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => void stop()}
          >
            Stop timer
          </button>
        )}
      </div>
      {error && <p className="settings-field-error">{error}</p>}

      {running.length > 0 && (
        <div className="time-running">
          {running.map((r) => (
            <div key={r.taskId} className="time-running-card">
              <strong>{r.title}</strong>
              <span>
                Running · {r.runningMinutes + r.actualMinutes}m total
                {r.estimatedMinutes ? ` / ${r.estimatedMinutes}m est` : ""}
              </span>
              <button
                className="btn secondary"
                type="button"
                disabled={busy}
                onClick={() => void stop(r.taskId)}
              >
                Stop
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="section-label">Open tasks</div>
      <div className="entity-list">
        {tasks.length === 0 ? (
          <div className="empty">No open tasks.</div>
        ) : (
          tasks.slice(0, 40).map((t) => {
            const row = summary.find((s) => s.taskId === t.id);
            const actual = row?.actualMinutes ?? t.actualMinutes ?? 0;
            const est = t.estimatedMinutes;
            return (
              <div key={t.id} className="entity-row time-row">
                <div>
                  <div className="entity-title">{t.title}</div>
                  <div className="entity-meta">
                    Actual {actual}m
                    {est ? ` · Est ${est}m` : " · No estimate"}
                    {row?.timerStartedAt ? " · running" : ""}
                  </div>
                </div>
                {row?.timerStartedAt ? (
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => void stop(t.id)}
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    className="btn"
                    type="button"
                    disabled={busy}
                    onClick={() => void start(t.id)}
                  >
                    Start
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="section-label">Report</div>
      <div className="time-report">
        <div className="tab-bar">
          {(["day", "week", "project"] as const).map((g) => (
            <button
              key={g}
              type="button"
              className={reportGroup === g ? "active" : ""}
              onClick={() => setReportGroup(g)}
            >
              {g === "day" ? "Day" : g === "week" ? "Week" : "Project"}
            </button>
          ))}
        </div>
        <div className="entity-meta" style={{ marginBottom: 8 }}>
          Total · {reportTotal}m
        </div>
        {reportRows.length === 0 ? (
          <div className="empty">No tracked time yet.</div>
        ) : (
          <div className="entity-list">
            {reportRows.map((r) => (
              <div key={r.key} className="entity-row">
                <div className="entity-title">{r.label}</div>
                <strong>{r.minutes}m</strong>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="section-label">History</div>
      {entries.length === 0 ? (
        <div className="empty">No time entries yet.</div>
      ) : (
        <div className="entity-list">
          {entries.slice(0, 50).map((e) => (
            <div key={e.id} className="entity-row time-entry-row">
              {editingId === e.id ? (
                <div className="time-entry-edit">
                  <div className="entity-title">{e.taskTitle}</div>
                  <div className="form-grid two">
                    <label className="field">
                      <span>Minutes</span>
                      <input
                        className="input"
                        type="number"
                        min={0}
                        value={editMinutes}
                        onChange={(ev) => setEditMinutes(ev.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Note</span>
                      <input
                        className="input"
                        value={editNote}
                        onChange={(ev) => setEditNote(ev.target.value)}
                        placeholder="Optional note"
                      />
                    </label>
                  </div>
                  <div className="row-actions">
                    <button
                      className="btn"
                      type="button"
                      disabled={busy}
                      onClick={() => void saveEdit(e.id)}
                    >
                      Save
                    </button>
                    <button
                      className="btn ghost"
                      type="button"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <div className="entity-title">
                      {e.taskTitle}
                      <span className="entity-meta"> · {e.minutes}m</span>
                    </div>
                    <div className="entity-meta">
                      {e.projectName ? `${e.projectName} · ` : ""}
                      {new Date(e.startedAt).toLocaleString()}
                      {e.endedAt
                        ? ` → ${new Date(e.endedAt).toLocaleTimeString()}`
                        : " (open)"}
                      {e.note ? ` · ${e.note}` : ""}
                    </div>
                  </div>
                  <div className="row-actions">
                    <button
                      className="btn secondary"
                      type="button"
                      disabled={busy}
                      onClick={() => beginEdit(e)}
                    >
                      Edit
                    </button>
                    <button
                      className="btn ghost"
                      type="button"
                      disabled={busy}
                      onClick={() => void removeEntry(e.id)}
                    >
                      Delete
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
