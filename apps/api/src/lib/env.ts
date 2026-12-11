import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Load key=value pairs from apps/api/.env into process.env (does not override). */
export function loadEnvFile() {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "../../.env"),
    join(process.cwd(), ".env"),
    join(process.cwd(), "apps/api/.env"),
  ];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
    break;
  }
}

export function googleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REDIRECT_URI,
  );
}

/** Non-sensitive — enough for Sign in with Google / publishing without Calendar verification. */
export const GOOGLE_SIGNIN_SCOPES = ["openid", "email", "profile"].join(" ");

/** Sensitive — meetings sync + Planning calendar. Request only via Connect Calendar. */
export const GOOGLE_CALENDAR_SCOPE =
  "https://www.googleapis.com/auth/calendar";

export const GOOGLE_CALENDAR_CONNECT_SCOPES = [
  GOOGLE_SIGNIN_SCOPES,
  GOOGLE_CALENDAR_SCOPE,
].join(" ");

/** @deprecated use GOOGLE_SIGNIN_SCOPES or GOOGLE_CALENDAR_CONNECT_SCOPES */
export const GOOGLE_SCOPES = GOOGLE_CALENDAR_CONNECT_SCOPES;

export function hasGoogleCalendarScope(
  scopes: string | null | undefined,
): boolean {
  if (!scopes) return false;
  return scopes.split(/[\s,]+/).some(
    (s) =>
      s === GOOGLE_CALENDAR_SCOPE ||
      s === "https://www.googleapis.com/auth/calendar.events" ||
      s.endsWith("/auth/calendar"),
  );
}

export const WEB_ORIGIN =
  process.env.WEB_ORIGIN ?? "http://localhost:5173";

/** Origins allowed by CORS (WEB_ORIGIN + local + optional EXTRA_CORS_ORIGINS). */
export function corsOrigins(): string[] {
  const extra = (process.env.EXTRA_CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [
    ...new Set([
      WEB_ORIGIN,
      "https://planner.dmsinstitute.org",
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://localhost:8080",
      "http://localhost:1420",
      "tauri://localhost",
      ...extra,
    ]),
  ];
}
