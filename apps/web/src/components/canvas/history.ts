/**
 * Page versions (OneNote "Page Versions") kept on this device in IndexedDB.
 * One snapshot at most every 5 minutes of editing, 40 per page. Locked pages
 * are never snapshotted (that would store plaintext).
 */

export type CanvasVersion = {
  id: string;
  noteId: string;
  at: string;
  content: string;
  bytes: number;
};

const DB = "dms-canvas-versions";
const STORE = "versions";
const MIN_GAP_MS = 5 * 60_000;
const MAX_PER_NOTE = 40;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: "id" });
      s.createIndex("noteId", "noteId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listVersions(noteId: string): Promise<CanvasVersion[]> {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const req = db
        .transaction(STORE)
        .objectStore(STORE)
        .index("noteId")
        .getAll(noteId);
      req.onsuccess = () =>
        resolve(
          (req.result as CanvasVersion[]).sort((a, b) =>
            b.at.localeCompare(a.at),
          ),
        );
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function snapshotVersion(
  noteId: string,
  content: string,
  force = false,
): Promise<boolean> {
  try {
    const existing = await listVersions(noteId);
    const last = existing[0];
    if (!force && last) {
      if (last.content === content) return false;
      if (Date.now() - new Date(last.at).getTime() < MIN_GAP_MS) return false;
    }
    const db = await open();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.put({
      id: `${noteId}:${Date.now()}`,
      noteId,
      at: new Date().toISOString(),
      content,
      bytes: content.length,
    } satisfies CanvasVersion);
    for (const old of existing.slice(MAX_PER_NOTE - 1)) store.delete(old.id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteVersions(noteId: string): Promise<void> {
  const all = await listVersions(noteId);
  if (!all.length) return;
  const db = await open();
  const tx = db.transaction(STORE, "readwrite");
  for (const v of all) tx.objectStore(STORE).delete(v.id);
}
