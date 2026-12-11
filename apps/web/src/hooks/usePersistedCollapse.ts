import { useEffect, useState } from "react";

/** Persist a boolean panel-collapse preference in localStorage. */
export function usePersistedCollapse(
  storageKey: string,
  defaultCollapsed = false,
): [boolean, (next: boolean | ((prev: boolean) => boolean)) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw === "1") return true;
      if (raw === "0") return false;
    } catch {
      /* ignore */
    }
    return defaultCollapsed;
  });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, collapsed ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [storageKey, collapsed]);

  return [collapsed, setCollapsed];
}
