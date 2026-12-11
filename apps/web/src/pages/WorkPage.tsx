import { useEffect, useState } from "react";
import {
  addLocalDays,
  formatClockTime,
  formatCopyDailyTotals,
  formatCopyTimesheet,
  formatDurationWords,
  formatHoursColon,
  formatTimesheetCsv,
  formatWeekdayMd,
  localDateKey,
  parseLocalDateKey,
  secondsToDecimalHours,
  type WorkTimesheetView,
} from "@dms/shared";
import WorkControl from "../components/WorkControl";
import { fromDateTimeLocalValue, toDateTimeLocalValue } from "../lib/dates";
import { useTimeFormat } from "../hooks/useTimeFormat";
import { useTasksQuery } from "../hooks/useTasks";
import { api } from "../api/client";
import {
  useWorkGoal,
  useWorkLog,
  useWorkMutations,
  useWorkStatus,
  useWorkTimesheet,
} from "../hooks/useWork";

const VIEWS: { id: WorkTimesheetView; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "pay_period", label: "Pay period" },
  { id: "custom", label: "Custom" },
];

function shiftRange(
  view: WorkTimesheetView,
  start: string,
  end: string,
  dir: -1 | 1,
): { start: string; end: string } {
  if (view === "day") {
    const next = localDateKey(addLocalDays(parseLocalDateKey(start), dir));
    return { start: next, end: next };
  }
  if (view === "week") {
    const nextStart = localDateKey(addLocalDays(parseLocalDateKey(start), dir * 7));
    const nextEnd = localDateKey(addLocalDays(parseLocalDateKey(end), dir * 7));
    return { start: nextStart, end: nextEnd };
  }
  const days =
    Math.round(
      (parseLocalDateKey(end).getTime() - parseLocalDateKey(start).getTime()) /
        86_400_000,
    ) + 1;
  const nextStart = localDateKey(addLocalDays(parseLocalDateKey(start), dir * days));
  const nextEnd = localDateKey(addLocalDays(parseLocalDateKey(end), dir * days));
  return { start: nextStart, end: nextEnd };
}

export default function WorkPage() {
  const [timeFormat] = useTimeFormat();
  const hour12 = timeFormat === "12h";
  const statusQ = useWorkStatus();
  const goalQ = useWorkGoal();
  const mutations = useWorkMutations();
  const tasksQ = useTasksQuery();
  const [view, setView] = useState<WorkTimesheetView>("week");
  const today = localDateKey();
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [addStart, setAddStart] = useState("");
  const [addEnd, setAddEnd] = useState("");
  const [addTaskId, setAddTaskId] = useState("");
  const [addNote, setAddNote] = useState("");

  const [editId, setEditId] = useState<string | null>(null);
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [editNote, setEditNote] = useState("");
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [history, setHistory] = useState<
    Array<{ id: string; field: string; oldValue: string | null; newValue: string | null; createdAt: string }>
  >([]);

  const [dailyHours, setDailyHours] = useState("");
  const [weeklyHours, setWeeklyHours] = useState("");
  const [payDays, setPayDays] = useState("");
  const [payAnchor, setPayAnchor] = useState("");
  const [goalsSeeded, setGoalsSeeded] = useState(false);

  const timesheetQ = useWorkTimesheet(
    view,
    start,
    view === "custom" ? end : undefined,
  );
  const sheet = timesheetQ.data;
  const rangeStart = sheet?.start ?? start;
  const rangeEnd = sheet?.end ?? end;
  const logQ = useWorkLog(rangeStart, rangeEnd);

  const dash = statusQ.data?.dashboard;
  const goal = goalQ.data;

  useEffect(() => {
    if (!goal || goalsSeeded) return;
    setDailyHours(String(goal.dailyMinutes / 60));
    setWeeklyHours(String(goal.weeklyMinutes / 60));
    setPayDays(String(goal.payPeriodDays));
    setPayAnchor(goal.payPeriodAnchor);
    setGoalsSeeded(true);
  }, [goal, goalsSeeded]);

  const openTasks = (tasksQ.data ?? []).filter(
    (t) => !t.archived && t.status !== "completed" && t.status !== "cancelled",
  );

  async function copy(kind: "timesheet" | "daily") {
    if (!sheet) return;
    const text =
      kind === "timesheet"
        ? formatCopyTimesheet(sheet.days, hour12)
        : formatCopyDailyTotals(sheet.days);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setError("Could not copy");
    }
  }

  function exportCsv() {
    if (!sheet) return;
    const csv = formatTimesheetCsv(sheet.days);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `timesheet-${sheet.start}-${sheet.end}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function saveGoals() {
    const daily = Number(dailyHours);
    const weekly = Number(weeklyHours);
    const period = Number(payDays);
    if (!Number.isFinite(daily) || daily < 0 || !Number.isFinite(weekly) || weekly < 0) {
      setError("Goals must be non-negative hours");
      return;
    }
    try {
      await mutations.updateGoal.mutateAsync({
        dailyMinutes: Math.round(daily * 60),
        weeklyMinutes: Math.round(weekly * 60),
        payPeriodDays: Number.isFinite(period) && period >= 1 ? Math.round(period) : undefined,
        payPeriodAnchor: payAnchor || undefined,
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save goals");
    }
  }

  async function saveAdd() {
    const startIso = fromDateTimeLocalValue(addStart);
    const endIso = fromDateTimeLocalValue(addEnd);
    if (!startIso || !endIso) {
      setError("Start and end are required");
      return;
    }
    try {
      await mutations.addInterval.mutateAsync({
        startTime: startIso,
        endTime: endIso,
        taskId: addTaskId || null,
        note: addNote.trim() || null,
      });
      setAddOpen(false);
      setAddStart("");
      setAddEnd("");
      setAddTaskId("");
      setAddNote("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add time");
    }
  }

  async function saveEdit() {
    if (!editId) return;
    const startIso = fromDateTimeLocalValue(editStart);
    const endIso = fromDateTimeLocalValue(editEnd);
    if (!startIso || !endIso) {
      setError("Start and end are required");
      return;
    }
    try {
      await mutations.updateInterval.mutateAsync({
        id: editId,
        body: {
          startTime: startIso,
          endTime: endIso,
          note: editNote.trim() ? editNote.trim() : null,
        },
      });
      setEditId(null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    }
  }

  async function toggleHistory(id: string) {
    if (historyId === id) {
      setHistoryId(null);
      return;
    }
    try {
      const rows = await api.work.intervalHistory(id);
      setHistory(rows);
      setHistoryId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load history");
    }
  }

  const daysWithWork = sheet?.days.filter(
    (d) => d.intervals.length > 0 || d.totalSeconds > 0,
  );

  return (
    <div className="work-page">
      <div className="page-head">
        <div>
          <h1>Work</h1>
          <p>Track actual time, compare it to your goals, and copy a timesheet.</p>
        </div>
        <WorkControl />
      </div>

      {error && <p className="settings-field-error">{error}</p>}

      {dash && (
        <section className="work-dashboard" aria-label="Work goals">
          <div className="work-dash-row">
            <span>Today</span>
            <strong>
              {formatHoursColon(dash.todaySeconds)} /{" "}
              {formatHoursColon(dash.dailyGoalMinutes * 60)}
              {dash.todayMet ? " ✓" : ""}
            </strong>
          </div>
          <div className="work-dash-row">
            <span>This week</span>
            <strong>
              {formatHoursColon(dash.weekSeconds)} /{" "}
              {formatHoursColon(dash.weeklyGoalMinutes * 60)}
            </strong>
          </div>
          <div className="work-dash-row">
            <span>Remaining</span>
            <strong>{formatHoursColon(dash.remainingWeekSeconds)}</strong>
          </div>
        </section>
      )}

      <section className="work-timesheet">
        <div className="section-label">Timesheet</div>
        <div className="work-range-bar">
          <div className="tab-bar">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                className={view === v.id ? "active" : ""}
                onClick={() => {
                  setView(v.id);
                  if (v.id === "day") {
                    setStart(today);
                    setEnd(today);
                  } else if (v.id === "custom" && sheet) {
                    setStart(sheet.start);
                    setEnd(sheet.end);
                  }
                }}
              >
                {v.label}
              </button>
            ))}
          </div>
          <div className="work-range-nav">
            <button
              className="btn secondary"
              type="button"
              aria-label="Previous"
              onClick={() => {
                const next = shiftRange(view, rangeStart, rangeEnd, -1);
                setStart(next.start);
                setEnd(next.end);
              }}
            >
              ←
            </button>
            <span className="work-range-label">{sheet?.label ?? "…"}</span>
            <button
              className="btn secondary"
              type="button"
              aria-label="Next"
              onClick={() => {
                const next = shiftRange(view, rangeStart, rangeEnd, 1);
                setStart(next.start);
                setEnd(next.end);
              }}
            >
              →
            </button>
          </div>
          {view === "custom" && (
            <div className="work-custom-range">
              <input
                className="input"
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
              <input
                className="input"
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="work-copy-row">
          <button className="btn secondary" type="button" onClick={() => void copy("timesheet")}>
            {copied === "timesheet" ? "Copied" : "Copy Timesheet"}
          </button>
          <button className="btn secondary" type="button" onClick={() => void copy("daily")}>
            {copied === "daily" ? "Copied" : "Copy Daily Totals"}
          </button>
          <button className="btn secondary" type="button" onClick={exportCsv}>
            Export CSV
          </button>
        </div>

        {!sheet || (daysWithWork && daysWithWork.length === 0) ? (
          <div className="empty">No tracked work in this range.</div>
        ) : (
          <div className="work-sheet">
            {sheet.days.map((day) => {
              if (day.intervals.length === 0 && day.totalSeconds === 0) {
                return null;
              }
              return (
                <div key={day.date} className="work-sheet-day">
                  <div className="work-sheet-dayname">
                    {formatWeekdayMd(day.date).split(" ")[0]}
                  </div>
                  <div className="work-sheet-intervals">
                    {day.intervals.map((iv) => (
                      <div key={iv.id}>
                        {formatClockTime(iv.startTime, hour12)} –{" "}
                        {formatClockTime(iv.endTime, hour12)}
                        {iv.taskTitle ? (
                          <span className="entity-meta"> · {iv.taskTitle}</span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <div className="work-sheet-total">
                    {formatHoursColon(day.totalSeconds)}
                  </div>
                </div>
              );
            })}
            <div className="work-sheet-day work-sheet-week-total">
              <div />
              <div>Range total</div>
              <div className="work-sheet-total">
                {formatHoursColon(sheet.totalSeconds)}
                <span className="entity-meta">
                  {" "}
                  ({secondsToDecimalHours(sheet.totalSeconds)} h)
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      <section>
        <div className="section-label">Time log</div>
        <div className="row-actions" style={{ marginBottom: 10 }}>
          <button
            className="btn secondary"
            type="button"
            onClick={() => {
              setAddOpen((v) => !v);
              if (!addStart) {
                const d = new Date();
                d.setMinutes(0, 0, 0);
                setAddStart(toDateTimeLocalValue(d.toISOString()));
                const e = new Date(d);
                e.setHours(e.getHours() + 1);
                setAddEnd(toDateTimeLocalValue(e.toISOString()));
              }
            }}
          >
            {addOpen ? "Cancel" : "Add time"}
          </button>
        </div>
        {addOpen && (
          <div className="panel work-add-panel">
            <div className="form-grid two">
              <label className="field">
                <span>Start</span>
                <input
                  className="input"
                  type="datetime-local"
                  value={addStart}
                  onChange={(e) => setAddStart(e.target.value)}
                />
              </label>
              <label className="field">
                <span>End</span>
                <input
                  className="input"
                  type="datetime-local"
                  value={addEnd}
                  onChange={(e) => setAddEnd(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Task</span>
                <select
                  className="input"
                  value={addTaskId}
                  onChange={(e) => setAddTaskId(e.target.value)}
                >
                  <option value="">No task</option>
                  {openTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Note</span>
                <input
                  className="input"
                  value={addNote}
                  onChange={(e) => setAddNote(e.target.value)}
                  placeholder="Optional"
                />
              </label>
            </div>
            <button
              className="btn"
              type="button"
              disabled={mutations.busy}
              onClick={() => void saveAdd()}
            >
              Save interval
            </button>
          </div>
        )}

        {(logQ.data?.days ?? []).filter((d) => d.intervals.length > 0).length ===
        0 ? (
          <div className="empty">No intervals yet.</div>
        ) : (
          (logQ.data?.days ?? []).map((day) => {
            if (day.intervals.length === 0) return null;
            return (
              <div key={day.date} className="work-log-day">
                <div className="work-log-date">{day.date}</div>
                {day.intervals.map((iv) => (
                  <div key={iv.id} className="entity-row time-entry-row">
                    {editId === iv.id ? (
                      <div className="time-entry-edit">
                        <div className="form-grid two">
                          <label className="field">
                            <span>Start</span>
                            <input
                              className="input"
                              type="datetime-local"
                              value={editStart}
                              onChange={(e) => setEditStart(e.target.value)}
                            />
                          </label>
                          <label className="field">
                            <span>End</span>
                            <input
                              className="input"
                              type="datetime-local"
                              value={editEnd}
                              onChange={(e) => setEditEnd(e.target.value)}
                            />
                          </label>
                          <label className="field">
                            <span>Note</span>
                            <input
                              className="input"
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                            />
                          </label>
                        </div>
                        <div className="row-actions">
                          <button
                            className="btn"
                            type="button"
                            disabled={mutations.busy}
                            onClick={() => void saveEdit()}
                          >
                            Save
                          </button>
                          <button
                            className="btn ghost"
                            type="button"
                            onClick={() => setEditId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <div className="entity-title">
                            {iv.endTime
                              ? `${formatClockTime(iv.startTime, hour12).replace(/\s/g, " ")}–${formatClockTime(iv.endTime, hour12)}`
                              : `${formatClockTime(iv.startTime, hour12)}–…`}
                            <span className="entity-meta">
                              {" "}
                              · {iv.taskTitle ?? "No task"} ·{" "}
                              {formatDurationWords(
                                iv.endTime ? iv.durationSeconds : day.totalSeconds,
                              )}
                            </span>
                          </div>
                          {iv.note ? (
                            <div className="entity-meta">{iv.note}</div>
                          ) : null}
                          {iv.manuallyEdited ? (
                            <div className="entity-meta">Edited</div>
                          ) : null}
                          {historyId === iv.id && history.length > 0 ? (
                            <ul className="work-history">
                              {history.map((h) => (
                                <li key={h.id}>
                                  {new Date(h.createdAt).toLocaleString()} · {h.field}:{" "}
                                  {h.oldValue ?? "—"} → {h.newValue ?? "—"}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                        <div className="row-actions">
                          <button
                            className="btn secondary"
                            type="button"
                            disabled={!iv.endTime}
                            onClick={() => {
                              setEditId(iv.id);
                              setEditStart(toDateTimeLocalValue(iv.startTime));
                              setEditEnd(toDateTimeLocalValue(iv.endTime));
                              setEditNote(iv.note ?? "");
                            }}
                          >
                            Edit
                          </button>
                          <button
                            className="btn ghost"
                            type="button"
                            onClick={() => void toggleHistory(iv.id)}
                          >
                            History
                          </button>
                          <button
                            className="btn ghost"
                            type="button"
                            disabled={mutations.busy}
                            onClick={() => {
                              if (!window.confirm("Delete this interval?")) return;
                              void mutations.removeInterval.mutateAsync(iv.id);
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
                <div className="work-log-total">
                  Total {formatDurationWords(day.totalSeconds)}
                </div>
              </div>
            );
          })
        )}
      </section>

      <section className="work-goals-edit">
        <div className="section-label">Goals</div>
        <p className="settings-desc">
          Goals never create logged time. Default is 4 hours/day and 20
          hours/week.
        </p>
        <div className="form-grid two">
          <label className="field">
            <span>Daily target (hours)</span>
            <input
              className="input"
              type="number"
              min={0}
              step={0.25}
              value={dailyHours}
              onChange={(e) => setDailyHours(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Weekly target (hours)</span>
            <input
              className="input"
              type="number"
              min={0}
              step={0.25}
              value={weeklyHours}
              onChange={(e) => setWeeklyHours(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Pay period (days)</span>
            <input
              className="input"
              type="number"
              min={1}
              max={31}
              value={payDays}
              onChange={(e) => setPayDays(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Pay period starts</span>
            <input
              className="input"
              type="date"
              value={payAnchor}
              onChange={(e) => setPayAnchor(e.target.value)}
            />
          </label>
        </div>
        <button
          className="btn"
          type="button"
          disabled={mutations.updateGoal.isPending}
          onClick={() => void saveGoals()}
        >
          Save goals
        </button>
      </section>
    </div>
  );
}
