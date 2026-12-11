import { useCallback } from "react";
import { useUiPrefs } from "./useUiPrefs";

/** Subdivisions per hour for minor grid lines. 0 = hours only (default). */
export type CalendarMinorPerHour = 0 | 2 | 4 | 6 | 12;

const STORAGE_KEY = "dms-calendar-minor-per-hour";

export const CALENDAR_MINOR_OPTIONS: {
  value: CalendarMinorPerHour;
  label: string;
  hint: string;
}[] = [
  { value: 0, label: "Off", hint: "Hour lines only" },
  { value: 2, label: "2 / hour", hint: "Every 30 minutes" },
  { value: 4, label: "4 / hour", hint: "Every 15 minutes" },
  { value: 6, label: "6 / hour", hint: "Every 10 minutes" },
  { value: 12, label: "12 / hour", hint: "Every 5 minutes" },
];

function parseMinor(raw: string | null): CalendarMinorPerHour {
  const n = Number(raw);
  if (n === 2 || n === 4 || n === 6 || n === 12) return n;
  return 0;
}

export function getCalendarMinorPerHour(): CalendarMinorPerHour {
  try {
    return parseMinor(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 0;
  }
}

export function setCalendarMinorPerHour(value: CalendarMinorPerHour) {
  try {
    localStorage.setItem(STORAGE_KEY, String(value));
  } catch {
    /* ignore */
  }
}

/** Minutes between visual grid ticks. */
export function tickMinFromMinorPerHour(minorPerHour: CalendarMinorPerHour) {
  return minorPerHour > 0 ? 60 / minorPerHour : 60;
}

export function useCalendarMinorPerHour() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const fromAccount = prefs.calendarMinorPerHour;
  const value: CalendarMinorPerHour =
    fromAccount === 0 ||
    fromAccount === 2 ||
    fromAccount === 4 ||
    fromAccount === 6 ||
    fromAccount === 12
      ? fromAccount
      : loading
        ? getCalendarMinorPerHour()
        : 0;

  const set = useCallback(
    (next: CalendarMinorPerHour) => {
      setCalendarMinorPerHour(next);
      void patchUiPrefs({ calendarMinorPerHour: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}

/** Whether the synced-calendar toggle strip is shown on Calendar. Default: off. */
export function getShowCalendarSources(): boolean {
  try {
    return localStorage.getItem("dms-calendar-show-sources") === "1";
  } catch {
    return false;
  }
}

export function setShowCalendarSources(value: boolean) {
  try {
    localStorage.setItem("dms-calendar-show-sources", value ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function useShowCalendarSources() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value =
    prefs.showCalendarSources ??
    (loading ? getShowCalendarSources() : false);

  const set = useCallback(
    (next: boolean) => {
      setShowCalendarSources(next);
      void patchUiPrefs({ showCalendarSources: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}

/**
 * Show start–end time inside scheduled planning blocks.
 * Off by default — the grid position already conveys the time.
 */
export function getShowBlockTime(): boolean {
  try {
    return localStorage.getItem("dms-show-block-time") === "1";
  } catch {
    return false;
  }
}

export function setShowBlockTime(value: boolean) {
  try {
    localStorage.setItem("dms-show-block-time", value ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function useShowBlockTime() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value =
    prefs.showBlockTime ?? (loading ? getShowBlockTime() : false);

  const set = useCallback(
    (next: boolean) => {
      setShowBlockTime(next);
      void patchUiPrefs({ showBlockTime: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}
