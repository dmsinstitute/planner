import { useCallback } from "react";
import { useUiPrefs } from "./useUiPrefs";

const STORAGE_KEY = "dms-folder-include-descendants";

/**
 * When viewing a task folder, also list tasks in nested subfolders.
 * Default: off — each folder shows only its own tasks.
 */
export function getFolderIncludeDescendants(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setFolderIncludeDescendants(value: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function useFolderIncludeDescendants() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value =
    prefs.folderIncludeDescendants ??
    (loading ? getFolderIncludeDescendants() : false);

  const set = useCallback(
    (next: boolean) => {
      setFolderIncludeDescendants(next);
      void patchUiPrefs({ folderIncludeDescendants: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}
