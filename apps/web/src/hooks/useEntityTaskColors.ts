import { useCallback } from "react";
import type { Folder, Project, Task } from "@dms/shared";
import { folderPathLabel } from "../lib/folderTree";
import { useUiPrefs } from "./useUiPrefs";

export type EntityTaskColors = {
  folders: Record<string, string>;
  projects: Record<string, string>;
};

const EMPTY_COLORS: EntityTaskColors = { folders: {}, projects: {} };
const COLORS_KEY = "dms-entity-task-colors";
const PATH_KEY = "dms-show-task-location-path";

function normalizeHex(raw: string): string | null {
  const v = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    const r = v[1]!;
    const g = v[2]!;
    const b = v[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

export function getEntityTaskColors(): EntityTaskColors {
  try {
    const raw = localStorage.getItem(COLORS_KEY);
    if (!raw) return EMPTY_COLORS;
    const parsed = JSON.parse(raw) as Partial<EntityTaskColors>;
    const folders: Record<string, string> = {};
    const projects: Record<string, string> = {};
    if (parsed.folders && typeof parsed.folders === "object") {
      for (const [id, color] of Object.entries(parsed.folders)) {
        const hex = typeof color === "string" ? normalizeHex(color) : null;
        if (hex) folders[id] = hex;
      }
    }
    if (parsed.projects && typeof parsed.projects === "object") {
      for (const [id, color] of Object.entries(parsed.projects)) {
        const hex = typeof color === "string" ? normalizeHex(color) : null;
        if (hex) projects[id] = hex;
      }
    }
    return { folders, projects };
  } catch {
    return EMPTY_COLORS;
  }
}

export function setEntityTaskColors(next: EntityTaskColors) {
  try {
    localStorage.setItem(COLORS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function useEntityTaskColors() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value: EntityTaskColors = prefs.entityTaskColors
    ? {
        folders: { ...(prefs.entityTaskColors.folders ?? {}) },
        projects: { ...(prefs.entityTaskColors.projects ?? {}) },
      }
    : loading
      ? getEntityTaskColors()
      : EMPTY_COLORS;

  const persist = useCallback(
    (next: EntityTaskColors) => {
      setEntityTaskColors(next);
      void patchUiPrefs({ entityTaskColors: next });
    },
    [patchUiPrefs],
  );

  const setFolderColor = useCallback(
    (folderId: string, color: string | null) => {
      const folders = { ...value.folders };
      if (!color) delete folders[folderId];
      else {
        const hex = normalizeHex(color);
        if (hex) folders[folderId] = hex;
      }
      persist({ ...value, folders });
    },
    [persist, value],
  );

  const setProjectColor = useCallback(
    (projectId: string, color: string | null) => {
      const projects = { ...value.projects };
      if (!color) delete projects[projectId];
      else {
        const hex = normalizeHex(color);
        if (hex) projects[projectId] = hex;
      }
      persist({ ...value, projects });
    },
    [persist, value],
  );

  return { colors: value, setFolderColor, setProjectColor } as const;
}

/** Project color wins; else the task’s folder color (then parent folders). */
export function resolveTaskAccentColor(
  task: Pick<Task, "folderId" | "projectId">,
  colors: EntityTaskColors,
  folders: Folder[],
): string | null {
  if (task.projectId) {
    const pc = colors.projects[task.projectId];
    if (pc) return pc;
  }
  if (!task.folderId) return null;
  const byId = new Map(folders.map((f) => [f.id, f]));
  let cur: Folder | undefined = byId.get(task.folderId);
  while (cur) {
    if (cur.isInbox) return null;
    const fc = colors.folders[cur.id];
    if (fc) return fc;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return null;
}

export function getShowTaskLocationPath(): boolean {
  try {
    return localStorage.getItem(PATH_KEY) === "1";
  } catch {
    return false;
  }
}

export function setShowTaskLocationPath(value: boolean) {
  try {
    localStorage.setItem(PATH_KEY, value ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function useShowTaskLocationPath() {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const value =
    prefs.showTaskLocationPath ??
    (loading ? getShowTaskLocationPath() : false);

  const set = useCallback(
    (next: boolean) => {
      setShowTaskLocationPath(next);
      void patchUiPrefs({ showTaskLocationPath: next });
    },
    [patchUiPrefs],
  );

  return [value, set] as const;
}

/** e.g. "Acme · Work / Sprint" or just folder / project alone. */
export function taskLocationPathLabel(
  task: Pick<Task, "folderId" | "projectId">,
  folders: Folder[],
  projects: Project[],
): string | null {
  const projectName = task.projectId
    ? (projects.find((p) => p.id === task.projectId)?.name ?? null)
    : null;
  const folderLabel = folderPathLabel(folders, task.folderId);
  const folderPart =
    folderLabel && folderLabel !== "Inbox" ? folderLabel : null;
  if (projectName && folderPart) return `${projectName} · ${folderPart}`;
  if (projectName) return projectName;
  if (folderPart) return folderPart;
  return null;
}
