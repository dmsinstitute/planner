import { eq } from "drizzle-orm";
import { DEFAULT_MAX_FOLDER_DEPTH } from "@dms/shared";
import { db } from "../db/client.js";
import { folders, users } from "../db/schema.js";

export type FolderRow = typeof folders.$inferSelect;

export function getMaxFolderDepth(userId: string): number {
  const row = db
    .select({ maxFolderDepth: users.maxFolderDepth })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  return row?.maxFolderDepth ?? DEFAULT_MAX_FOLDER_DEPTH;
}

/** Depth of a folder: root (parentId null) = 1. */
export function folderDepth(
  folderId: string | null,
  byId: Map<string, FolderRow>,
): number {
  if (!folderId) return 0;
  let depth = 0;
  let current: string | null = folderId;
  const seen = new Set<string>();
  while (current) {
    if (seen.has(current)) break;
    seen.add(current);
    depth += 1;
    const row = byId.get(current);
    if (!row) break;
    current = row.parentId;
  }
  return depth;
}

export function loadUserFolders(userId: string): FolderRow[] {
  return db.select().from(folders).where(eq(folders.userId, userId)).all();
}

export function foldersById(rows: FolderRow[]): Map<string, FolderRow> {
  return new Map(rows.map((f) => [f.id, f]));
}

/** Collect folder id and all descendant ids. */
export function collectDescendantIds(
  rootId: string,
  rows: FolderRow[],
): Set<string> {
  const children = new Map<string | null, string[]>();
  for (const f of rows) {
    const key = f.parentId;
    const list = children.get(key) ?? [];
    list.push(f.id);
    children.set(key, list);
  }
  const out = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const child of children.get(id) ?? []) stack.push(child);
  }
  return out;
}

/** Would assigning `folderId` under `newParentId` create a cycle? */
export function wouldCreateCycle(
  folderId: string,
  newParentId: string | null,
  byId: Map<string, FolderRow>,
): boolean {
  if (!newParentId) return false;
  if (newParentId === folderId) return true;
  let current: string | null = newParentId;
  const seen = new Set<string>();
  while (current) {
    if (current === folderId) return true;
    if (seen.has(current)) return true;
    seen.add(current);
    current = byId.get(current)?.parentId ?? null;
  }
  return false;
}

/**
 * Depth of a new/moved folder if parented under parentId.
 * Root (null parent) => 1.
 */
export function depthUnderParent(
  parentId: string | null,
  byId: Map<string, FolderRow>,
): number {
  if (!parentId) return 1;
  return folderDepth(parentId, byId) + 1;
}

/**
 * After moving folderId under newParentId, max depth among folderId and its
 * descendants (relative depths preserved).
 */
export function maxDepthAfterMove(
  folderId: string,
  newParentId: string | null,
  rows: FolderRow[],
  byId: Map<string, FolderRow>,
): number {
  const subtree = collectDescendantIds(folderId, rows);
  const oldDepth = folderDepth(folderId, byId);
  const newDepth = depthUnderParent(newParentId, byId);
  const delta = newDepth - oldDepth;
  let max = newDepth;
  for (const id of subtree) {
    if (id === folderId) continue;
    max = Math.max(max, folderDepth(id, byId) + delta);
  }
  return max;
}
