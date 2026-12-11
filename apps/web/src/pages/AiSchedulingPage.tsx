import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  DEFAULT_TIMELINE_SCROLL_HOUR,
  type ScheduleSuggestion,
  type SchedulingPrefs,
} from "@dms/shared";
import { api } from "../api/client";

const DEFAULT_PREFS: Required<SchedulingPrefs> = {
  workdayStartHour: 9,
  workdayEndHour: 18,
  daysAhead: 7,
  defaultEstimateMinutes: 60,
  timelineScrollHour: DEFAULT_TIMELINE_SCROLL_HOUR,
};

export default function AiSchedulingPage() {
  const [suggestions, setSuggestions] = useState<ScheduleSuggestion[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [prefs, setPrefs] = useState<Required<SchedulingPrefs>>({
    ...DEFAULT_PREFS,
  });
  const [prefsDraft, setPrefsDraft] = useState<Required<SchedulingPrefs>>({
    ...DEFAULT_PREFS,
  });
  const [lastAppliedBlockIds, setLastAppliedBlockIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const loadPrefs = useCallback(async () => {
    try {
      const s = await api.settings.get();
      const next: Required<SchedulingPrefs> = {
        workdayStartHour:
          s.schedulingPrefs?.workdayStartHour ?? DEFAULT_PREFS.workdayStartHour,
        workdayEndHour:
          s.schedulingPrefs?.workdayEndHour ?? DEFAULT_PREFS.workdayEndHour,
        daysAhead: s.schedulingPrefs?.daysAhead ?? DEFAULT_PREFS.daysAhead,
        defaultEstimateMinutes:
          s.schedulingPrefs?.defaultEstimateMinutes ??
          DEFAULT_PREFS.defaultEstimateMinutes,
        timelineScrollHour:
          s.schedulingPrefs?.timelineScrollHour ??
          DEFAULT_PREFS.timelineScrollHour,
      };
      setPrefs(next);
      setPrefsDraft(next);
    } catch {
      /* keep defaults */
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.aiScheduling.suggestions({
        days: prefs.daysAhead,
        limit: 12,
      });
      setSuggestions(res.suggestions);
      const next: Record<string, boolean> = {};
      for (const s of res.suggestions) next[s.taskId] = true;
      setSelected(next);
      setError(null);
      setMessage(
        res.count
          ? `${res.count} heuristic suggestion${res.count === 1 ? "" : "s"} (no LLM)`
          : "No unscheduled open tasks to place",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }, [prefs.daysAhead]);

  useEffect(() => {
    void loadPrefs();
  }, [loadPrefs]);

  useEffect(() => {
    void load();
  }, [load]);

  async function savePrefs(e: FormEvent) {
    e.preventDefault();
    if (prefsDraft.workdayEndHour <= prefsDraft.workdayStartHour) {
      setError("Workday end hour must be after start hour");
      return;
    }
    setSavingPrefs(true);
    try {
      const s = await api.settings.update({
        schedulingPrefs: prefsDraft,
      });
      const next: Required<SchedulingPrefs> = {
        workdayStartHour:
          s.schedulingPrefs?.workdayStartHour ?? prefsDraft.workdayStartHour,
        workdayEndHour:
          s.schedulingPrefs?.workdayEndHour ?? prefsDraft.workdayEndHour,
        daysAhead: s.schedulingPrefs?.daysAhead ?? prefsDraft.daysAhead,
        defaultEstimateMinutes:
          s.schedulingPrefs?.defaultEstimateMinutes ??
          prefsDraft.defaultEstimateMinutes,
        timelineScrollHour:
          s.schedulingPrefs?.timelineScrollHour ??
          prefsDraft.timelineScrollHour,
      };
      setPrefs(next);
      setPrefsDraft(next);
      setMessage("Scheduling preferences saved");
      setError(null);
      // Refresh suggestions with new hours / estimate / horizon
      setLoading(true);
      try {
        const res = await api.aiScheduling.suggestions({
          days: next.daysAhead,
          limit: 12,
        });
        setSuggestions(res.suggestions);
        const sel: Record<string, boolean> = {};
        for (const s of res.suggestions) sel[s.taskId] = true;
        setSelected(sel);
      } finally {
        setLoading(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save prefs");
    } finally {
      setSavingPrefs(false);
    }
  }

  async function apply() {
    const picked = suggestions.filter((s) => selected[s.taskId]);
    if (!picked.length) return;
    setLoading(true);
    try {
      const res = await api.aiScheduling.apply(
        picked.map((s) => ({
          taskId: s.taskId,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
      );
      setLastAppliedBlockIds(res.blockIds ?? res.created.map((b) => b.id));
      setMessage(
        `Scheduled ${res.count} task${res.count === 1 ? "" : "s"} — you can undo this apply`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Apply failed");
    } finally {
      setLoading(false);
    }
  }

  async function undoLast() {
    if (!lastAppliedBlockIds.length) return;
    setLoading(true);
    try {
      const res = await api.aiScheduling.undo(lastAppliedBlockIds);
      setMessage(
        `Undid ${res.deleted} planning block${res.deleted === 1 ? "" : "s"}`,
      );
      setLastAppliedBlockIds([]);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Undo failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>AI Scheduling</h1>
          <p>
            Heuristic packing into free work-hour slots — not an LLM. Prefs
            control hours, horizon, and default estimates.
          </p>
        </div>
        <div className="collab-toolbar">
          <button
            className="btn secondary"
            type="button"
            disabled={loading}
            onClick={() => void load()}
          >
            Refresh
          </button>
          <button
            className="btn"
            type="button"
            disabled={loading || !suggestions.some((s) => selected[s.taskId])}
            onClick={() => void apply()}
          >
            Apply selected
          </button>
          <button
            className="btn secondary"
            type="button"
            disabled={loading || lastAppliedBlockIds.length === 0}
            onClick={() => void undoLast()}
          >
            Undo last apply
          </button>
        </div>
      </div>
      {error && <p className="settings-field-error">{error}</p>}
      {message && <p className="settings-hint">{message}</p>}

      <div className="section-label">Preferences</div>
      <form className="ai-prefs-form" onSubmit={(e) => void savePrefs(e)}>
        <div className="settings-field">
          <label htmlFor="workdayStart">Workday start hour</label>
          <input
            id="workdayStart"
            className="input"
            type="number"
            min={0}
            max={23}
            value={prefsDraft.workdayStartHour}
            onChange={(e) =>
              setPrefsDraft((p) => ({
                ...p,
                workdayStartHour: Number(e.target.value),
              }))
            }
          />
        </div>
        <div className="settings-field">
          <label htmlFor="workdayEnd">Workday end hour</label>
          <input
            id="workdayEnd"
            className="input"
            type="number"
            min={1}
            max={24}
            value={prefsDraft.workdayEndHour}
            onChange={(e) =>
              setPrefsDraft((p) => ({
                ...p,
                workdayEndHour: Number(e.target.value),
              }))
            }
          />
        </div>
        <div className="settings-field">
          <label htmlFor="daysAhead">Days ahead</label>
          <input
            id="daysAhead"
            className="input"
            type="number"
            min={1}
            max={21}
            value={prefsDraft.daysAhead}
            onChange={(e) =>
              setPrefsDraft((p) => ({
                ...p,
                daysAhead: Number(e.target.value),
              }))
            }
          />
        </div>
        <div className="settings-field">
          <label htmlFor="defaultEstimate">Default estimate (minutes)</label>
          <input
            id="defaultEstimate"
            className="input"
            type="number"
            min={15}
            max={480}
            step={15}
            value={prefsDraft.defaultEstimateMinutes}
            onChange={(e) =>
              setPrefsDraft((p) => ({
                ...p,
                defaultEstimateMinutes: Number(e.target.value),
              }))
            }
          />
        </div>
        <button className="btn secondary" type="submit" disabled={savingPrefs}>
          {savingPrefs ? "Saving…" : "Save preferences"}
        </button>
      </form>

      <div className="section-label">Suggestions</div>
      {suggestions.length === 0 ? (
        <div className="empty">
          {loading ? "Loading…" : "Nothing to schedule right now."}
        </div>
      ) : (
        <div className="entity-list">
          {suggestions.map((s) => (
            <label key={s.taskId} className="entity-row ai-suggest-row">
              <input
                type="checkbox"
                checked={!!selected[s.taskId]}
                onChange={(e) =>
                  setSelected((prev) => ({
                    ...prev,
                    [s.taskId]: e.target.checked,
                  }))
                }
              />
              <div>
                <div className="entity-title">{s.title}</div>
                <div className="entity-meta">
                  {new Date(s.startTime).toLocaleString()} →{" "}
                  {new Date(s.endTime).toLocaleTimeString()} ·{" "}
                  {s.estimatedMinutes}m
                </div>
                <div className="entity-meta">{s.reason}</div>
              </div>
            </label>
          ))}
        </div>
      )}
    </>
  );
}
