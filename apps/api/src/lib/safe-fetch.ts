/**
 * Outbound fetch to a user-supplied URL (SSRF guard).
 *
 * In production the server must never be steered at itself, the Docker
 * network, or cloud metadata (169.254.169.254). Only http(s) to hosts that
 * resolve to public addresses, no redirects (a public URL could bounce to an
 * internal one), short timeout. DMS_DEV_AUTH=1 or DMS_ALLOW_PRIVATE_FETCH=1
 * allows private targets for local development (e.g. Franklin on localhost).
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function privateAllowed(): boolean {
  return process.env.DMS_DEV_AUTH === "1" || process.env.DMS_ALLOW_PRIVATE_FETCH === "1";
}

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) || // link-local / metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return true;
    if (x.startsWith("fe8") || x.startsWith("fe9") || x.startsWith("fea") || x.startsWith("feb")) return true; // link-local
    if (x.startsWith("fc") || x.startsWith("fd")) return true; // unique local
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]!);
    return false;
  }
  return true; // not an IP at all — treat as unsafe
}

export class UnsafeUrlError extends Error {}

export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError("Only http(s) URLs are allowed");
  }
  if (url.username || url.password) throw new UnsafeUrlError("Credentials in URLs are not allowed");
  if (privateAllowed()) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) {
    throw new UnsafeUrlError("That address is not reachable from the server");
  }
  return url;
}

export async function safeFetch(raw: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const url = await assertPublicUrl(raw);
  const { timeoutMs = 12_000, ...rest } = init;
  return fetch(url, { ...rest, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
}
