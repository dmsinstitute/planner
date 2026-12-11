import type { User } from "@dms/shared";

const AUTH_MODE_KEY = "dms_auth_mode";
const USER_KEY = "dms_user_id";

/** IndexedDB guest identity — never sent to the API. */
export const LOCAL_USER_ID = "user_local";

/** Legacy API user id from the old “Local Dev” button. Treated as Local, not cloud. */
export const LEGACY_DEV_USER_ID = "user_dev_local";

export type AuthMode = "local" | "cloud";

export function getAuthMode(): AuthMode | null {
  const raw = localStorage.getItem(AUTH_MODE_KEY);
  return raw === "local" || raw === "cloud" ? raw : null;
}

export function setAuthMode(mode: AuthMode) {
  localStorage.setItem(AUTH_MODE_KEY, mode);
}

export function isLocalMode(): boolean {
  return getAuthMode() === "local";
}

export function isCloudUserId(id: string | null | undefined): boolean {
  if (!id) return false;
  if (id === LOCAL_USER_ID || id === LEGACY_DEV_USER_ID) return false;
  return true;
}

export function localGuestUser(): User {
  const ts = new Date().toISOString();
  return {
    id: LOCAL_USER_ID,
    email: "local@this-device.planner",
    displayName: "Local",
    avatarUrl: null,
    createdAt: ts,
    updatedAt: ts,
  };
}

export function enterLocalSession() {
  setAuthMode("local");
  localStorage.setItem(USER_KEY, LOCAL_USER_ID);
}

export function enterCloudSession(userId: string) {
  setAuthMode("cloud");
  localStorage.setItem(USER_KEY, userId);
}

export function clearSession() {
  localStorage.removeItem(AUTH_MODE_KEY);
  localStorage.removeItem(USER_KEY);
}
