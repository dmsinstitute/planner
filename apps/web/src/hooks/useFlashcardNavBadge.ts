import { useCallback } from "react";
import { useUiPrefs } from "./useUiPrefs";

const STORAGE_KEY = "dms-flashcard-nav-badge";

/** Show due-count badge on Flashcards nav. Default: on. */
export function getShowFlashcardNavBadge(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return true;
    return raw === "1";
  } catch {
    return true;
  }
}

export function setShowFlashcardNavBadge(value: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function useShowFlashcardNavBadge() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value =
    prefs.showFlashcardNavBadge ??
    (loading ? getShowFlashcardNavBadge() : true);

  const set = useCallback(
    (next: boolean) => {
      setShowFlashcardNavBadge(next);
      void patchUiPrefs({ showFlashcardNavBadge: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}
