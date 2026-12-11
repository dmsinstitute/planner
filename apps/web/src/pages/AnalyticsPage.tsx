import { useCallback, useEffect, useMemo, useState } from "react";
import type { AnalyticsSummary } from "@dms/shared";
import { api } from "../api/client";

type Preset = "this_week" | "last_7" | "last_30" | "custom";

function toDateInput(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function startOfWeek(d = new Date()): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  return x;
}

function rangeForPreset(preset: Preset): { from: string; to: string } | null {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  if (preset === "this_week") {
    const start = startOfWeek(today);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { from: toDateInput(start), to: toDateInput(end) };
  }
  if (preset === "last_7") {
    const end = new Date(today);
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toDateInput(start), to: toDateInput(end) };
  }
  if (preset === "last_30") {
    const end = new Date(today);
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { from: toDateInput(start), to: toDateInput(end) };
  }
  return null;
}

function exportCsv(data: AnalyticsSummary) {
  const lines: string[] = [];
  lines.push("metric,value");
  lines.push(`tasksOpen,${data.tasksOpen}`);
  lines.push(`tasksCompleted,${data.tasksCompleted}`);
  lines.push(`tasksCompletedInRange,${data.tasksCompletedThisWeek}`);
  lines.push(`projectsActive,${data.projectsActive}`);
  lines.push(`goalsActive,${data.goalsActive}`);
  lines.push(`plannedMinutes,${data.plannedMinutesThisWeek}`);
  lines.push(`actualMinutes,${data.actualMinutesThisWeek}`);
  lines.push(`estimatedMinutesOpen,${data.estimatedMinutesOpen}`);
  lines.push(`completionRate,${data.completionRate}`);
  lines.push(`streakDays,${data.streakDays ?? 0}`);
  lines.push(`rangeStart,${data.rangeStart ?? ""}`);
  lines.push(`rangeEnd,${data.rangeEnd ?? ""}`);
  lines.push("");
  lines.push("date,completions,plannedMinutes,actualMinutes");
  const plannedMap = new Map(
    (data.plannedVsActualByDay ?? []).map((d) => [d.date, d]),
  );
  for (const day of data.completionsByDay) {
    const pa = plannedMap.get(day.date);
    lines.push(
      `${day.date},${day.count},${pa?.plannedMinutes ?? 0},${pa?.actualMinutes ?? 0}`,
    );
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `analytics-${data.rangeStart?.slice(0, 10) ?? "export"}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState<Preset>("this_week");
  const initial = useMemo(() => rangeForPreset("this_week")!, []);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);

  const load = useCallback(async (fromIso: string, toIso: string) => {
    try {
      const summary = await api.analytics.summary({ from: fromIso, to: toIso });
      setData(summary);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }, []);

  useEffect(() => {
    void load(from, to);
  }, [from, to, load]);

  function applyPreset(next: Preset) {
    setPreset(next);
    const range = rangeForPreset(next);
    if (range) {
      setFrom(range.from);
      setTo(range.to);
    }
  }

  const maxCompletion = Math.max(
    1,
    ...(data?.completionsByDay.map((d) => d.count) ?? [1]),
  );
  const maxMinutes = Math.max(
    1,
    ...(data?.plannedVsActualByDay ?? []).flatMap((d) => [
      d.plannedMinutes,
      d.actualMinutes,
    ]),
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Analytics</h1>
          <p>Completion and planning metrics for the selected range.</p>
        </div>
        {data && (
          <button
            className="btn secondary"
            type="button"
            onClick={() => exportCsv(data)}
          >
            Export CSV
          </button>
        )}
      </div>

      <div className="analytics-range">
        <div className="tab-bar">
          {(
            [
              ["this_week", "This week"],
              ["last_7", "Last 7 days"],
              ["last_30", "Last 30 days"],
              ["custom", "Custom"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={preset === id ? "active" : ""}
              onClick={() => applyPreset(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="form-grid two analytics-range-inputs">
          <label className="field">
            <span>From</span>
            <input
              className="input"
              type="date"
              value={from}
              onChange={(e) => {
                setPreset("custom");
                setFrom(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>To</span>
            <input
              className="input"
              type="date"
              value={to}
              onChange={(e) => {
                setPreset("custom");
                setTo(e.target.value);
              }}
            />
          </label>
        </div>
      </div>

      {error && <p className="settings-field-error">{error}</p>}
      {!data ? (
        <div className="empty">Loading…</div>
      ) : (
        <>
          <div className="meta-grid analytics-grid">
            <div className="stat">
              <div className="stat-value">{data.tasksOpen}</div>
              <div className="stat-label">Open tasks</div>
            </div>
            <div className="stat">
              <div className="stat-value">{data.tasksCompletedThisWeek}</div>
              <div className="stat-label">Completed in range</div>
            </div>
            <div className="stat">
              <div className="stat-value">
                {Math.round(data.completionRate * 100)}%
              </div>
              <div className="stat-label">Completion rate</div>
            </div>
            <div className="stat">
              <div className="stat-value">{data.streakDays ?? 0}</div>
              <div className="stat-label">Streak (days)</div>
            </div>
            <div className="stat">
              <div className="stat-value">{data.plannedMinutesThisWeek}</div>
              <div className="stat-label">Planned minutes</div>
            </div>
            <div className="stat">
              <div className="stat-value">{data.actualMinutesThisWeek}</div>
              <div className="stat-label">Tracked minutes</div>
            </div>
            <div className="stat">
              <div className="stat-value">{data.projectsActive}</div>
              <div className="stat-label">Active projects</div>
            </div>
            <div className="stat">
              <div className="stat-value">{data.goalsActive}</div>
              <div className="stat-label">Active goals</div>
            </div>
          </div>

          <div className="section-label">Completions</div>
          <div
            className="analytics-bars"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, data.completionsByDay.length)}, minmax(0, 1fr))`,
            }}
          >
            {data.completionsByDay.map((d) => (
              <div key={d.date} className="analytics-bar-col">
                <div
                  className="analytics-bar"
                  style={{ height: `${(d.count / maxCompletion) * 100}%` }}
                  title={`${d.count}`}
                />
                <span>
                  {new Date(d.date + "T12:00:00").toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </div>
            ))}
          </div>

          <div className="section-label">Planned vs actual (minutes)</div>
          <div
            className="analytics-bars analytics-dual-bars"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, (data.plannedVsActualByDay ?? []).length)}, minmax(0, 1fr))`,
            }}
          >
            {(data.plannedVsActualByDay ?? []).map((d) => (
              <div key={d.date} className="analytics-bar-col">
                <div className="analytics-dual">
                  <div
                    className="analytics-bar analytics-bar-planned"
                    style={{
                      height: `${(d.plannedMinutes / maxMinutes) * 100}%`,
                    }}
                    title={`Planned ${d.plannedMinutes}m`}
                  />
                  <div
                    className="analytics-bar analytics-bar-actual"
                    style={{
                      height: `${(d.actualMinutes / maxMinutes) * 100}%`,
                    }}
                    title={`Actual ${d.actualMinutes}m`}
                  />
                </div>
                <span>
                  {new Date(d.date + "T12:00:00").toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </div>
            ))}
          </div>
          <div className="analytics-legend">
            <span>
              <i className="analytics-swatch planned" /> Planned
            </span>
            <span>
              <i className="analytics-swatch actual" /> Actual
            </span>
          </div>

          <div className="section-label">By status</div>
          <div className="entity-list">
            {Object.entries(data.byStatus).map(([status, count]) => (
              <div key={status} className="entity-row">
                <span className={`status-badge status-${status}`}>{status}</span>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
