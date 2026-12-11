import { useCallback, useEffect } from "react";
import type { TimeFormat } from "../lib/timeline";
import { useUiPrefs } from "./useUiPrefs";

const STORAGE_KEY = "dms-time-format";

function parseFormat(raw: string | null): TimeFormat {
  return raw === "12h" ? "12h" : "24h";
}

export function getTimeFormat(): TimeFormat {
  try {
    return parseFormat(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "24h";
  }
}

export function applyTimeFormat(value: TimeFormat = getTimeFormat()) {
  try {
    document.documentElement.dataset.timeFormat = value;
  } catch {
    /* ignore */
  }
}

export function setTimeFormat(value: TimeFormat) {
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    /* ignore */
  }
  applyTimeFormat(value);
}

/** Apply saved format once at app start (and keep dataset in sync). */
export function initTimeFormat() {
  applyTimeFormat(getTimeFormat());
}

/** 12-hour (AM/PM) vs 24-hour clock — saved on the user account. */
export function useTimeFormat() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value: TimeFormat =
    prefs.timeFormat === "12h" || prefs.timeFormat === "24h"
      ? prefs.timeFormat
      : loading
        ? getTimeFormat()
        : "24h";

  useEffect(() => {
    applyTimeFormat(value);
  }, [value]);

  const set = useCallback(
    (next: TimeFormat) => {
      setTimeFormat(next);
      void patchUiPrefs({ timeFormat: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}
