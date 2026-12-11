const DB_NAME = "dms-backup";
const STORE = "kv";
const DIR_KEY = "directory";
const NAME_KEY = "dms-backup-folder-name";
const LAST_KEY = "dms-backup-last-at";
const ERROR_KEY = "dms-backup-last-error";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function idbGet<T>(key: string): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
      }),
  );
}

function idbSet(key: string, value: unknown): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      }),
  );
}

function idbDel(key: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export function directoryPickerSupported(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

export function readBackupFolderName(): string | null {
  try {
    return localStorage.getItem(NAME_KEY);
  } catch {
    return null;
  }
}

export function readBackupLastAt(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

export function readBackupLastError(): string | null {
  try {
    return localStorage.getItem(ERROR_KEY);
  } catch {
    return null;
  }
}

export function markBackupSuccess(): void {
  try {
    localStorage.setItem(LAST_KEY, new Date().toISOString());
    localStorage.removeItem(ERROR_KEY);
  } catch {
    /* ignore */
  }
}

export function markBackupError(message: string): void {
  try {
    localStorage.setItem(ERROR_KEY, message.slice(0, 240));
  } catch {
    /* ignore */
  }
}

export async function getBackupDirectory(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return (await idbGet<FileSystemDirectoryHandle>(DIR_KEY)) ?? null;
  } catch {
    return null;
  }
}

export async function setBackupDirectory(
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  await idbSet(DIR_KEY, handle);
  try {
    localStorage.setItem(NAME_KEY, handle.name);
  } catch {
    /* ignore */
  }
}

export async function clearBackupDirectory(): Promise<void> {
  try {
    await idbDel(DIR_KEY);
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(NAME_KEY);
  } catch {
    /* ignore */
  }
}

export async function ensureBackupPermission(
  handle: FileSystemDirectoryHandle,
  interactive: boolean,
): Promise<boolean> {
  const query = handle.queryPermission?.bind(handle);
  const request = handle.requestPermission?.bind(handle);
  if (!query) return true;
  const current = await query({ mode: "readwrite" });
  if (current === "granted") return true;
  if (!interactive || !request) return false;
  const next = await request({ mode: "readwrite" });
  return next === "granted";
}

export async function pickBackupDirectory(): Promise<FileSystemDirectoryHandle> {
  const picker = window.showDirectoryPicker;
  if (!picker) {
    throw new Error("This browser cannot choose a backup folder.");
  }
  const handle = await picker({
    id: "dms-planner-backup",
    mode: "readwrite",
    startIn: "documents",
  });
  await setBackupDirectory(handle);
  return handle;
}

const BACKUP_ROOT = "DMS-Planner";

export async function writeBackupTree(
  root: FileSystemDirectoryHandle,
  files: { path: string; body: string }[],
): Promise<void> {
  const base = await root.getDirectoryHandle(BACKUP_ROOT, { create: true });
  for (const file of files) {
    const parts = file.path.replace(/^\/+/, "").split("/").filter(Boolean);
    if (parts.length === 0) continue;
    let dir = base;
    for (const part of parts.slice(0, -1)) {
      dir = await dir.getDirectoryHandle(part, { create: true });
    }
    const name = parts[parts.length - 1]!;
    const fh = await dir.getFileHandle(name, { create: true });
    const writable = await fh.createWritable();
    await writable.write(file.body);
    await writable.close();
  }
}
