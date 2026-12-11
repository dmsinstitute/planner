import { useCallback } from "react";
import { useUiPrefs } from "./useUiPrefs";

export const DEFAULT_NAV_ORDER = [
  "notes",
  "learn",
  "knowledge",
  "flashcards",
  "aac",
  "projects",
  "goals",
  "reminders",
  "tasks",
  "kanban",
  "gantt",
  "time",
  "calendar",
  "planner",
  "aiScheduling",
  "analytics",
  "collaboration",
] as const;

export type NavItemId = (typeof DEFAULT_NAV_ORDER)[number];

const STORAGE_KEY = "dms-nav-order";

function isNavItemId(id: string): id is NavItemId {
  return (DEFAULT_NAV_ORDER as readonly string[]).includes(id);
}

export function normalizeNavOrder(raw: unknown): NavItemId[] {
  const seen = new Set<NavItemId>();
  const out: NavItemId[] = [];
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id === "string" && isNavItemId(id) && !seen.has(id)) {
        out.push(id);
        seen.add(id);
      }
    }
  }
  for (const id of DEFAULT_NAV_ORDER) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

export function getNavOrder(): NavItemId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_NAV_ORDER];
    return normalizeNavOrder(JSON.parse(raw) as unknown);
  } catch {
    return [...DEFAULT_NAV_ORDER];
  }
}

export function setNavOrder(order: NavItemId[]) {
  const normalized = normalizeNavOrder(order);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* ignore */
  }
}

export function reorderNav(
  order: NavItemId[],
  from: NavItemId,
  to: NavItemId,
): NavItemId[] {
  if (from === to) return order;
  const next = [...order];
  const fromIdx = next.indexOf(from);
  const toIdx = next.indexOf(to);
  if (fromIdx < 0 || toIdx < 0) return order;
  next.splice(fromIdx, 1);
  next.splice(toIdx, 0, from);
  return next;
}

export function useNavOrder() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const order = normalizeNavOrder(
    prefs.navOrder ?? (loading ? getNavOrder() : DEFAULT_NAV_ORDER),
  );

  const setOrder = useCallback(
    (next: NavItemId[]) => {
      const normalized = normalizeNavOrder(next);
      setNavOrder(normalized);
      void patchUiPrefs({ navOrder: normalized });
    },
    [patchUiPrefs],
  );

  const move = useCallback(
    (from: NavItemId, to: NavItemId) => {
      setOrder(reorderNav(order, from, to));
    },
    [order, setOrder],
  );

  return { order, setOrder, move } as const;
}

const REORDER_KEY = "dms-nav-reorder";

/** Allow drag-to-reorder of primary nav labels. Default: off. */
export function getNavReorderEnabled(): boolean {
  try {
    return localStorage.getItem(REORDER_KEY) === "1";
  } catch {
    return false;
  }
}

export function setNavReorderEnabled(value: boolean) {
  try {
    localStorage.setItem(REORDER_KEY, value ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function useNavReorderEnabled() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value =
    prefs.navReorderEnabled ??
    (loading ? getNavReorderEnabled() : false);

  const set = useCallback(
    (next: boolean) => {
      setNavReorderEnabled(next);
      void patchUiPrefs({ navReorderEnabled: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}
