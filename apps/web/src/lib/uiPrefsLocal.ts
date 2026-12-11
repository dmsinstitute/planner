import type { EntityTaskColors, UiPrefs } from "@dms/shared";

/** Collect legacy device-local prefs for one-time upload to the account. */
export function collectLocalUiPrefs(): UiPrefs {
  const out: UiPrefs = {};
  try {
    const theme = localStorage.getItem("dms-theme");
    if (theme === "system" || theme === "light" || theme === "dark") {
      out.theme = theme;
    }
  } catch {
    /* ignore */
  }
  try {
    const tf = localStorage.getItem("dms-time-format");
    if (tf === "12h" || tf === "24h") out.timeFormat = tf;
  } catch {
    /* ignore */
  }
  try {
    const minor = Number(localStorage.getItem("dms-calendar-minor-per-hour"));
    if (
      minor === 0 ||
      minor === 2 ||
      minor === 4 ||
      minor === 6 ||
      minor === 12
    ) {
      out.calendarMinorPerHour = minor;
    }
  } catch {
    /* ignore */
  }
  try {
    if (localStorage.getItem("dms-calendar-show-sources") === "1") {
      out.showCalendarSources = true;
    }
  } catch {
    /* ignore */
  }
  try {
    if (localStorage.getItem("dms-show-block-time") === "1") {
      out.showBlockTime = true;
    }
  } catch {
    /* ignore */
  }
  try {
    if (localStorage.getItem("dms-show-task-location-path") === "1") {
      out.showTaskLocationPath = true;
    }
  } catch {
    /* ignore */
  }
  try {
    if (localStorage.getItem("dms-folder-include-descendants") === "1") {
      out.folderIncludeDescendants = true;
    }
  } catch {
    /* ignore */
  }
  try {
    if (localStorage.getItem("dms-nav-reorder") === "1") {
      out.navReorderEnabled = true;
    }
  } catch {
    /* ignore */
  }
  try {
    const badge = localStorage.getItem("dms-flashcard-nav-badge");
    if (badge === "0") out.showFlashcardNavBadge = false;
    else if (badge === "1") out.showFlashcardNavBadge = true;
  } catch {
    /* ignore */
  }
  try {
    if (localStorage.getItem("dms-show-quick-add-fab") === "0") {
      out.showQuickAddFab = false;
    } else if (localStorage.getItem("dms-show-quick-add-fab") === "1") {
      out.showQuickAddFab = true;
    }
  } catch {
    /* ignore */
  }
  try {
    const zoom = Number(localStorage.getItem("dms-calendar-zoom"));
    if (Number.isFinite(zoom) && zoom >= 0 && zoom <= 3) {
      out.calendarZoom = Math.round(zoom);
    }
  } catch {
    /* ignore */
  }
  try {
    const raw = localStorage.getItem("dms-nav-order");
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        out.navOrder = parsed.filter((x): x is string => typeof x === "string");
      }
    }
  } catch {
    /* ignore */
  }
  try {
    const raw = localStorage.getItem("dms-entity-task-colors");
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EntityTaskColors>;
      out.entityTaskColors = {
        folders:
          parsed.folders && typeof parsed.folders === "object"
            ? (parsed.folders as Record<string, string>)
            : {},
        projects:
          parsed.projects && typeof parsed.projects === "object"
            ? (parsed.projects as Record<string, string>)
            : {},
      };
    }
  } catch {
    /* ignore */
  }
  try {
    const rate = Number(localStorage.getItem("dms_tts_rate"));
    if (Number.isFinite(rate) && rate >= 0.5 && rate <= 2) out.ttsRate = rate;
  } catch {
    /* ignore */
  }
  try {
    const lang = localStorage.getItem("dms_tts_lang");
    if (lang && lang.length >= 2) out.ttsLang = lang;
  } catch {
    /* ignore */
  }
  try {
    const fs = localStorage.getItem("dms-fs-exit");
    if (
      fs === "bottom" ||
      fs === "left" ||
      fs === "right" ||
      fs === "top-left" ||
      fs === "top-right" ||
      fs === "top-center"
    ) {
      out.fullscreenExit = fs;
    }
  } catch {
    /* ignore */
  }
  return out;
}

export function uiPrefsHasAny(prefs: UiPrefs | null | undefined): boolean {
  if (!prefs) return false;
  return Object.keys(prefs).length > 0;
}

/** Mirror account prefs into localStorage so cold start (theme) stays fast. */
export function mirrorUiPrefsToLocal(prefs: UiPrefs) {
  try {
    if (prefs.theme) localStorage.setItem("dms-theme", prefs.theme);
    if (prefs.timeFormat) {
      localStorage.setItem("dms-time-format", prefs.timeFormat);
    }
    if (prefs.calendarMinorPerHour != null) {
      localStorage.setItem(
        "dms-calendar-minor-per-hour",
        String(prefs.calendarMinorPerHour),
      );
    }
    if (prefs.showCalendarSources != null) {
      localStorage.setItem(
        "dms-calendar-show-sources",
        prefs.showCalendarSources ? "1" : "0",
      );
    }
    if (prefs.showBlockTime != null) {
      localStorage.setItem(
        "dms-show-block-time",
        prefs.showBlockTime ? "1" : "0",
      );
    }
    if (prefs.showTaskLocationPath != null) {
      localStorage.setItem(
        "dms-show-task-location-path",
        prefs.showTaskLocationPath ? "1" : "0",
      );
    }
    if (prefs.folderIncludeDescendants != null) {
      localStorage.setItem(
        "dms-folder-include-descendants",
        prefs.folderIncludeDescendants ? "1" : "0",
      );
    }
    if (prefs.navReorderEnabled != null) {
      localStorage.setItem(
        "dms-nav-reorder",
        prefs.navReorderEnabled ? "1" : "0",
      );
    }
    if (prefs.showFlashcardNavBadge != null) {
      localStorage.setItem(
        "dms-flashcard-nav-badge",
        prefs.showFlashcardNavBadge ? "1" : "0",
      );
    }
    if (prefs.showQuickAddFab != null) {
      localStorage.setItem(
        "dms-show-quick-add-fab",
        prefs.showQuickAddFab ? "1" : "0",
      );
    }
    if (prefs.calendarZoom != null) {
      localStorage.setItem("dms-calendar-zoom", String(prefs.calendarZoom));
    }
    if (prefs.navOrder) {
      localStorage.setItem("dms-nav-order", JSON.stringify(prefs.navOrder));
    }
    if (prefs.entityTaskColors) {
      localStorage.setItem(
        "dms-entity-task-colors",
        JSON.stringify(prefs.entityTaskColors),
      );
    }
    if (prefs.ttsRate != null) {
      localStorage.setItem("dms_tts_rate", String(prefs.ttsRate));
    }
    if (prefs.ttsLang) localStorage.setItem("dms_tts_lang", prefs.ttsLang);
    if (prefs.fullscreenExit) {
      localStorage.setItem("dms-fs-exit", prefs.fullscreenExit);
    }
  } catch {
    /* ignore */
  }
}
