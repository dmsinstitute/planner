import type { Folder } from "@dms/shared";

export type FolderTreeNode = Folder & {
  depth: number;
  children: FolderTreeNode[];
};

/** Build a sorted forest from a flat folder list. */
export function buildFolderTree(folders: Folder[]): FolderTreeNode[] {
  const byParent = new Map<string | null, Folder[]>();
  for (const f of folders) {
    const key = f.parentId;
    const list = byParent.get(key) ?? [];
    list.push(f);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
    );
  }

  function walk(parentId: string | null, depth: number): FolderTreeNode[] {
    return (byParent.get(parentId) ?? []).map((f) => ({
      ...f,
      depth,
      children: walk(f.id, depth + 1),
    }));
  }

  return walk(null, 1);
}

export function folderDepthMap(folders: Folder[]): Map<string, number> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const depths = new Map<string, number>();
  function depthOf(id: string): number {
    const cached = depths.get(id);
    if (cached != null) return cached;
    const f = byId.get(id);
    if (!f) return 1;
    const d = f.parentId ? depthOf(f.parentId) + 1 : 1;
    depths.set(id, d);
    return d;
  }
  for (const f of folders) depthOf(f.id);
  return depths;
}

/** Flatten tree in display order (pre-order). */
export function flattenVisible(
  nodes: FolderTreeNode[],
  expanded: Set<string>,
): FolderTreeNode[] {
  const out: FolderTreeNode[] = [];
  function visit(list: FolderTreeNode[]) {
    for (const n of list) {
      out.push(n);
      if (n.children.length > 0 && expanded.has(n.id)) {
        visit(n.children);
      }
    }
  }
  visit(nodes);
  return out;
}

const EXPAND_KEY_DEFAULT = "dms-folder-expand";

export function loadExpandedIds(storageKey = EXPAND_KEY_DEFAULT): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function saveExpandedIds(
  ids: Set<string>,
  storageKey = EXPAND_KEY_DEFAULT,
) {
  localStorage.setItem(storageKey, JSON.stringify([...ids]));
}

/** Valid parent options when moving `folderId` (exclude self + descendants). */
export function moveParentOptions(
  folders: Folder[],
  folderId: string,
): Folder[] {
  const byParent = new Map<string | null, Folder[]>();
  for (const f of folders) {
    const list = byParent.get(f.parentId) ?? [];
    list.push(f);
    byParent.set(f.parentId, list);
  }
  const blocked = new Set<string>();
  const stack = [folderId];
  while (stack.length) {
    const id = stack.pop()!;
    if (blocked.has(id)) continue;
    blocked.add(id);
    for (const c of byParent.get(id) ?? []) stack.push(c.id);
  }
  return folders
    .filter((f) => !blocked.has(f.id) && !f.isInbox)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Breadcrumb label for a folder (e.g. "Work / Sprint"). */
export function folderPathLabel(
  folders: Folder[],
  folderId: string | null | undefined,
): string {
  if (!folderId) return "Inbox";
  const byId = new Map(folders.map((f) => [f.id, f]));
  const folder = byId.get(folderId);
  if (!folder) return "Inbox";
  if (folder.isInbox) return "Inbox";
  const parts: string[] = [];
  let cur: Folder | undefined = folder;
  while (cur && !cur.isInbox) {
    parts.unshift(cur.name);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return parts.join(" / ") || "Inbox";
}

/** Flat list of non-inbox folders in tree order (all expanded). */
export function flattenAllFolders(folders: Folder[]): FolderTreeNode[] {
  const treeFolders = folders.filter((f) => !f.isInbox);
  const tree = buildFolderTree(treeFolders);
  const expanded = new Set(treeFolders.map((f) => f.id));
  return flattenVisible(tree, expanded);
}

/** Drag MIME type for moving tasks onto folders. */
export const TASK_DRAG_MIME = "application/x-dms-task-id";

/** Drag MIME type for moving notes/boards onto notebooks. */
export const NOTE_DRAG_MIME = "application/x-dms-note-id";

/** Drag MIME type for filing reminders into folders. */
export const REMINDER_DRAG_MIME = "application/x-dms-reminder-id";

/** Drag MIME type for reordering folders among siblings. */
export const FOLDER_DRAG_MIME = "application/x-dms-folder-id";

/** Folder id plus every nested descendant. */
export function collectFolderDescendantIds(
  folders: Folder[],
  rootId: string,
): Set<string> {
  const ids = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * Reorder `dragId` before `overId` among siblings (same parent).
 * Returns updated { id, sortOrder } rows, or null if no change.
 */
export function siblingReorderUpdates(
  folders: Folder[],
  dragId: string,
  overId: string,
): { id: string; sortOrder: number }[] | null {
  if (dragId === overId) return null;
  const drag = folders.find((f) => f.id === dragId);
  const over = folders.find((f) => f.id === overId);
  if (!drag || !over || drag.isInbox || over.isInbox) return null;
  if (drag.parentId !== over.parentId) return null;

  const siblings = folders
    .filter(
      (f) =>
        !f.isInbox &&
        f.parentId === drag.parentId &&
        f.kind === drag.kind,
    )
    .sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
    );

  const without = siblings.filter((f) => f.id !== dragId);
  const overIdx = without.findIndex((f) => f.id === overId);
  if (overIdx < 0) return null;
  without.splice(overIdx, 0, drag);

  const updates = without.map((f, i) => ({ id: f.id, sortOrder: i }));
  const changed = updates.some((u) => {
    const prev = siblings.find((s) => s.id === u.id);
    return !prev || prev.sortOrder !== u.sortOrder;
  });
  return changed ? updates : null;
}

