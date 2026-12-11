import { useCallback } from "react";
import { useUiPrefs } from "./useUiPrefs";

const STORAGE_KEY = "dms-show-quick-add-fab";

/** Global Quick Add (FAB + N/R, Task/Reminder tabs). Default: on. */
export function getShowQuickAddFab(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return true;
    return raw === "1";
  } catch {
    return true;
  }
}

export function setShowQuickAddFab(value: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function useShowQuickAddFab() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value =
    prefs.showQuickAddFab ?? (loading ? getShowQuickAddFab() : true);

  const set = useCallback(
    (next: boolean) => {
      setShowQuickAddFab(next);
      void patchUiPrefs({ showQuickAddFab: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}
