const DB_NAME = "dms-planner-local";
const DB_VERSION = 1;

export const STORES = [
  "meta",
  "folders",
  "tasks",
  "projects",
  "notes",
  "notebooks",
  "noteSections",
  "noteLinks",
  "noteTags",
  "noteTagLinks",
  "taskNoteLinks",
  "calendars",
  "events",
  "planningBlocks",
  "reminders",
  "goals",
  "contexts",
  "timeEntries",
  "taskDependencies",
  "workGoals",
  "workSessions",
  "workIntervals",
  "workIntervalEdits",
  "flashcardDecks",
  "flashcards",
] as const;

export type StoreName = (typeof STORES)[number];

export type Row = { id: string; [key: string]: unknown };

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: "id" });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () =>
      reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export async function getAll<T extends Row>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  const tx = db.transaction(store, "readonly");
  return reqToPromise(tx.objectStore(store).getAll()) as Promise<T[]>;
}

export async function getById<T extends Row>(
  store: StoreName,
  id: string,
): Promise<T | undefined> {
  const db = await openDb();
  const tx = db.transaction(store, "readonly");
  const row = await reqToPromise(tx.objectStore(store).get(id));
  return (row as T | undefined) ?? undefined;
}

export async function putRow<T extends Row>(store: StoreName, row: T): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  const done = txDone(tx);
  tx.objectStore(store).put(row);
  await done;
  return row;
}

export async function deleteRow(store: StoreName, id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  const done = txDone(tx);
  tx.objectStore(store).delete(id);
  await done;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await getById<{ id: string; value: T }>("meta", key);
  return row?.value;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  await putRow("meta", { id: key, value });
}
