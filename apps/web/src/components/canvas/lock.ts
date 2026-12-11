/**
 * Password-protected canvas pages. PBKDF2-SHA256 → AES-GCM-256 in the browser;
 * only the envelope is persisted, so the API/SQLite never sees page text.
 * There is no recovery: a forgotten password means the page is unreadable.
 */
import type { CanvasDoc, CanvasLockedDoc } from "@dms/shared";

const ITERATIONS = 250_000;

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export type CanvasLockKey = { key: CryptoKey; salt: string; hint?: string };

export async function deriveLockKey(
  password: string,
  saltB64?: string,
  hint?: string,
): Promise<CanvasLockKey> {
  const salt = saltB64
    ? fromB64(saltB64)
    : crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { key, salt: toB64(salt), hint };
}

export async function encryptCanvas(
  doc: CanvasDoc,
  lock: CanvasLockKey,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    lock.key,
    new TextEncoder().encode(JSON.stringify(doc)),
  );
  const env: CanvasLockedDoc = {
    type: "canvas-locked",
    version: 1,
    salt: lock.salt,
    iv: toB64(iv),
    data: toB64(data),
    ...(lock.hint ? { hint: lock.hint } : {}),
  };
  return JSON.stringify(env);
}

export function parseLocked(raw: string): CanvasLockedDoc | null {
  try {
    const p = JSON.parse(raw) as CanvasLockedDoc;
    return p?.type === "canvas-locked" ? p : null;
  } catch {
    return null;
  }
}

/** Throws on a wrong password (AES-GCM tag mismatch). */
export async function decryptCanvas(
  env: CanvasLockedDoc,
  password: string,
): Promise<{ json: string; lock: CanvasLockKey }> {
  const lock = await deriveLockKey(password, env.salt, env.hint);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(env.iv) },
    lock.key,
    fromB64(env.data),
  );
  return { json: new TextDecoder().decode(plain), lock };
}
