import { useSyncExternalStore } from "react";
import {
  COMPACT_MAX_WIDTH,
  detectClientPlatform,
  type FormFactor,
} from "../lib/platform";

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

function getCompactSnapshot() {
  return window.innerWidth <= COMPACT_MAX_WIDTH;
}

function getServerSnapshot() {
  return false;
}

/** True when viewport is phone-width or narrow split-screen (chrome/nav). */
export function useCompactUi(): boolean {
  return useSyncExternalStore(subscribe, getCompactSnapshot, getServerSnapshot);
}

function getFormFactorSnapshot(): FormFactor {
  return detectClientPlatform().formFactor;
}

function getFormFactorServerSnapshot(): FormFactor {
  return "desktop";
}

/** Phone / tablet / desktop — for layout that must not leak across devices. */
export function useFormFactor(): FormFactor {
  return useSyncExternalStore(
    subscribe,
    getFormFactorSnapshot,
    getFormFactorServerSnapshot,
  );
}

function getPhoneSnapshot(): boolean {
  // Match detectClientPlatform: any narrow viewport is phone UI.
  return window.innerWidth < 768 || detectClientPlatform().formFactor === "phone";
}

function getPhoneServerSnapshot(): boolean {
  return false;
}

export function usePhoneUi(): boolean {
  return useSyncExternalStore(subscribe, getPhoneSnapshot, getPhoneServerSnapshot);
}
