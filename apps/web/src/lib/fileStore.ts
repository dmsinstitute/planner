/**
 * Learn PDFs. Cloud accounts upload to /api/files (streamed to disk on the
 * server); Local (guest) keeps the Blob in its own IndexedDB on this device.
 */
import { CSRF_HEADERS, isLocalMode } from "../api/client";

export type StoredFile = {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: string;
};

const DB = "dms-planner-files";
const STORE = "files";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const blobCache = new Map<string, Promise<Blob>>();

function authHeaders(): HeadersInit {
  // Session cookie authenticates; the header is the CSRF guard.
  return { ...CSRF_HEADERS };
}

export async function uploadFile(file: File): Promise<StoredFile> {
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Please choose a PDF file");
  }
  if (isLocalMode()) {
    const row: StoredFile & { blob: Blob } = {
      id: `file_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      name: file.name,
      mime: "application/pdf",
      size: file.size,
      createdAt: new Date().toISOString(),
      blob: file,
    };
    await idb("readwrite", (s) => s.put(row));
    const { blob: _b, ...meta } = row;
    return meta;
  }
  const res = await fetch("/api/files", {
    method: "POST",
    headers: {
      ...authHeaders(),
      "Content-Type": "application/pdf",
      "X-File-Name": encodeURIComponent(file.name),
    },
    body: file,
    credentials: "same-origin",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? "Upload failed");
  }
  return (await res.json()) as StoredFile;
}

export function loadFile(id: string): Promise<Blob> {
  const cached = blobCache.get(id);
  if (cached) return cached;
  const p = (async () => {
    if (isLocalMode()) {
      const row = await idb<(StoredFile & { blob: Blob }) | undefined>("readonly", (s) => s.get(id));
      if (!row) throw new Error("This PDF isn't stored on this device");
      return row.blob;
    }
    const res = await fetch(`/api/files/${encodeURIComponent(id)}`, {
      headers: authHeaders(),
      credentials: "same-origin",
    });
    if (!res.ok) throw new Error(res.status === 404 ? "PDF not found" : "Could not load PDF");
    return res.blob();
  })();
  blobCache.set(id, p);
  p.catch(() => blobCache.delete(id));
  return p;
}

export async function deleteFile(id: string): Promise<void> {
  blobCache.delete(id);
  if (isLocalMode()) {
    await idb("readwrite", (s) => s.delete(id));
    return;
  }
  await fetch(`/api/files/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
    credentials: "same-origin",
  });
}
