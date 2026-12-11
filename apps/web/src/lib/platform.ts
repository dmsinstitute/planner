/**
 * Client surface detection for adaptive chrome (iPad Notes-first, Tauri shell, PWA).
 * Compact chrome also kicks in for phones and narrow / split-screen desktop widths.
 */

export type FormFactor = "phone" | "tablet" | "desktop";
export type PlatformId = "ipad" | "iphone" | "android" | "desktop" | "tauri";
export type DisplayMode = "browser" | "standalone" | "tauri";

/** Drawer + bottom tabs; day-first calendar/planner. Split-screen half of ~2K ≈ 1024. */
export const COMPACT_MAX_WIDTH = 1024;

export type ClientPlatform = {
  platform: PlatformId;
  formFactor: FormFactor;
  displayMode: DisplayMode;
  /** Prefer Notes as the home surface (iPad / tablet PWA). */
  notesFirst: boolean;
  touch: boolean;
  /**
   * Phone, tablet/iPad, or narrow viewport (split-screen / small window).
   * Drives drawer nav + bottom tabs instead of persistent sidebar.
   */
  compact: boolean;
};

function isTauri(): boolean {
  return (
    typeof window !== "undefined" &&
    // Tauri 2 injects __TAURI_INTERNALS__
    ("__TAURI_INTERNALS__" in window ||
      "__TAURI__" in window ||
      navigator.userAgent.includes("Tauri"))
  );
}

function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  const mq = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    "standalone" in navigator &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return mq || iosStandalone;
}

function coarsePointer(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(pointer: coarse)").matches;
}

export function detectClientPlatform(): ClientPlatform {
  if (typeof window === "undefined") {
    return {
      platform: "desktop",
      formFactor: "desktop",
      displayMode: "browser",
      notesFirst: false,
      touch: false,
      compact: false,
    };
  }

  const ua = navigator.userAgent;
  const tauri = isTauri();
  const standalone = isStandaloneDisplay();
  const touch = coarsePointer() || navigator.maxTouchPoints > 1;

  // iPadOS 13+ may report as Mac; touch + Mac UA ≈ iPad
  const iPad =
    /iPad/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const iPhone = /iPhone|iPod/.test(ua) && !iPad;
  const android = /Android/i.test(ua);

  let platform: PlatformId = "desktop";
  if (tauri) platform = "tauri";
  else if (iPad) platform = "ipad";
  else if (iPhone) platform = "iphone";
  else if (android) platform = "android";

  const width = window.innerWidth;
  let formFactor: FormFactor = "desktop";
  // Width wins over UA so Chrome device mode / small windows get real phone chrome.
  if (
    width < 768 ||
    iPhone ||
    (android && width < 768) ||
    (touch && width < 768)
  ) {
    formFactor = "phone";
  } else if (
    iPad ||
    (touch && width >= 768 && width < 1280) ||
    (android && width < 1024)
  ) {
    formFactor = "tablet";
  }

  const displayMode: DisplayMode = tauri
    ? "tauri"
    : standalone
      ? "standalone"
      : "browser";

  // iPad (any) or tablet PWA → Notes-first; that's the Notes "app"
  const notesFirst =
    platform === "ipad" ||
    (formFactor === "tablet" && (standalone || touch));

  const compact =
    formFactor === "phone" ||
    formFactor === "tablet" ||
    platform === "ipad" ||
    width <= COMPACT_MAX_WIDTH;

  return {
    platform,
    formFactor,
    displayMode,
    notesFirst,
    touch,
    compact,
  };
}

/** Apply detection to <html> for CSS hooks. */
export function applyClientPlatform(
  info: ClientPlatform = detectClientPlatform(),
) {
  const root = document.documentElement;
  root.dataset.platform = info.platform;
  root.dataset.formFactor = info.formFactor;
  root.dataset.displayMode = info.displayMode;
  root.dataset.notesFirst = info.notesFirst ? "1" : "0";
  root.dataset.touch = info.touch ? "1" : "0";
  root.dataset.compact = info.compact ? "1" : "0";
  return info;
}

/** Map to API devices.platform enum. */
export function devicePlatformForApi(
  info: ClientPlatform = detectClientPlatform(),
): "web" | "ios" | "ubuntu" | "android" {
  if (info.platform === "tauri") return "ubuntu";
  if (info.platform === "android") return "android";
  if (info.platform === "ipad" || info.platform === "iphone") return "ios";
  return "web";
}

/** True Safari on iOS/iPadOS (not Chrome/Firefox/Edge wrappers). */
export function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)) return false;
  const appleMobile =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return appleMobile && /Safari|AppleWebKit/.test(ua);
}

/**
 * Show Add to Home Screen coaching: Apple device, still in Safari tabs,
 * not already launched from the home-screen icon.
 */
export function shouldOfferIosInstall(
  info: ClientPlatform = detectClientPlatform(),
): boolean {
  return (
    (info.platform === "ipad" || info.platform === "iphone") &&
    info.displayMode === "browser" &&
    isIosSafari()
  );
}
