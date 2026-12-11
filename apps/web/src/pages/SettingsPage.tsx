import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  DEFAULT_ENABLED_MODULES,
  DEFAULT_ESTIMATED_MINUTES,
  DEFAULT_MAX_FOLDER_DEPTH,
  DEFAULT_TASK_ESTIMATE_PRESETS,
  DEFAULT_TIMELINE_SCROLL_HOUR,
  MAX_DEFAULT_ESTIMATED_MINUTES,
  MAX_MAX_FOLDER_DEPTH,
  MAX_TASK_ESTIMATE_PRESET,
  MAX_TASK_PRESETS,
  MIN_DEFAULT_ESTIMATED_MINUTES,
  MIN_MAX_FOLDER_DEPTH,
  MIN_TASK_ESTIMATE_PRESET,
  MIN_TASK_PRESETS,
  MODULE_META,
  OPTIONAL_MODULES,
  TOGGLEABLE_CORE_MODULES,
  formatEstimatePresetLabel,
  normalizeTaskEstimatePresets,
  settingsSectionIdForHash,
  type ToggleableModuleId,
} from "@dms/shared";
import { api, getUserId, isLocalMode } from "../api/client";
import { useGoogleSyncMutation } from "../hooks/useGoogleSync";
import { defaultGoogleSyncRange } from "../lib/googleSyncRange";
import {
  CALENDAR_MINOR_OPTIONS,
  useCalendarMinorPerHour,
  useShowBlockTime,
  useShowCalendarSources,
  type CalendarMinorPerHour,
} from "../hooks/useCalendarGridPrefs";
import { useShowFlashcardNavBadge } from "../hooks/useFlashcardNavBadge";
import { useShowQuickAddFab } from "../hooks/useShowQuickAddFab";
import { useNavReorderEnabled } from "../hooks/useNavOrder";
import { useFolderIncludeDescendants } from "../hooks/useFolderIncludeDescendants";
import { useShowTaskLocationPath } from "../hooks/useEntityTaskColors";
import { useUiPrefs } from "../hooks/useUiPrefs";
import { PlatformsInstallHelp } from "../components/IosInstallGuide";
import LifeAreasSettings from "../components/LifeAreasSettings";
import EntityTaskColorsSettings from "../components/EntityTaskColorsSettings";
import { useNotificationPermission } from "../hooks/useNotificationPoll";
import { useModules } from "../lib/modules";
import { detectClientPlatform, shouldOfferIosInstall } from "../lib/platform";
import {
  enableWebPush,
  getWebPushStatus,
  webPushSupported,
  type WebPushStatus,
} from "../lib/webPush";
import {
  getThemePreference,
  setThemePreference,
  type ThemePreference,
} from "../lib/theme";
import {
  getTimeFormat,
  setTimeFormat,
} from "../hooks/useTimeFormat";
import type { TimeFormat } from "../lib/timeline";
import {
  applyColorPalette,
  DEFAULT_PALETTE_DRAFT,
} from "../lib/colorPalette";
import ColorPaletteEditor from "../components/ColorPaletteEditor";
import type { ColorPalettePreset } from "@dms/shared";
import SessionsSettings from "../components/SessionsSettings";
import LocalBackupSettings from "../components/LocalBackupSettings";
import {
  applyFullscreenExit,
  DEFAULT_FULLSCREEN_EXIT,
  FULLSCREEN_EXIT_OPTIONS,
  parseFullscreenExit,
  type FullscreenExitPos,
} from "../lib/fullscreenExit";

const MODULE_LINKS: { id: ToggleableModuleId; to: string; label: string }[] = [
  { id: "projects", to: "/projects", label: "Projects" },
  { id: "kanban", to: "/kanban", label: "Kanban" },
  { id: "gantt", to: "/gantt", label: "Gantt" },
  { id: "time", to: "/time", label: "Time" },
  { id: "goals", to: "/goals", label: "Goals" },
  { id: "analytics", to: "/analytics", label: "Analytics" },
  { id: "collaboration", to: "/collaboration", label: "Collaborate" },
  { id: "aiScheduling", to: "/ai-scheduling", label: "AI Scheduling" },
  { id: "knowledgeGraph", to: "/knowledge", label: "Knowledge" },
  { id: "flashcards", to: "/flashcards", label: "Flashcards" },
];

const THEME_OPTIONS: { value: ThemePreference; label: string; hint: string }[] =
  [
    {
      value: "system",
      label: "System",
      hint: "Follows your OS appearance setting",
    },
    {
      value: "light",
      label: "Light",
      hint: "Cool slate surface with teal accent",
    },
    {
      value: "dark",
      label: "Dark",
      hint: "True black with vivid planner blue",
    },
  ];

const TIME_FORMAT_OPTIONS: {
  value: TimeFormat;
  label: string;
  hint: string;
}[] = [
  { value: "12h", label: "12-hour", hint: "AM / PM (e.g. 2:30 PM)" },
  { value: "24h", label: "24-hour", hint: "00:00 – 23:59" },
];

export default function SettingsPage() {
  const { settings, updateSettings, isEnabled } = useModules();
  const { prefs, patchUiPrefs } = useUiPrefs();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const googleSync = useGoogleSyncMutation();
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [googleLink, setGoogleLink] = useState<{
    linked: boolean;
    calendarLinked: boolean;
    calendarNeedsReauth?: boolean;
    email: string | null;
  } | null>(null);
  const [minorPerHour, setMinorPerHour] = useCalendarMinorPerHour();
  const [showCalendarSources, setShowCalendarSources] =
    useShowCalendarSources();
  const [showBlockTime, setShowBlockTime] = useShowBlockTime();
  const [showFlashcardBadge, setShowFlashcardBadge] =
    useShowFlashcardNavBadge();
  const [showQuickAddFab, setShowQuickAddFab] = useShowQuickAddFab();
  const [navReorderEnabled, setNavReorderEnabled] = useNavReorderEnabled();
  const [folderIncludeDescendants, setFolderIncludeDescendants] =
    useFolderIncludeDescendants();
  const [showTaskLocationPath, setShowTaskLocationPath] =
    useShowTaskLocationPath();
  const {
    permission: notifPermission,
    requestPermission: requestNotifPermission,
  } = useNotificationPermission();
  const [pushStatus, setPushStatus] = useState<WebPushStatus>(() =>
    webPushSupported() ? "prompt" : "unsupported",
  );
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(() =>
    (prefs.theme as ThemePreference | undefined) ?? getThemePreference(),
  );
  const [timeFormat, setTimeFormatState] = useState<TimeFormat>(() =>
    prefs.timeFormat === "12h" || prefs.timeFormat === "24h"
      ? prefs.timeFormat
      : getTimeFormat(),
  );
  const [fullscreenExit, setFullscreenExit] = useState<FullscreenExitPos>(() =>
    parseFullscreenExit(prefs.fullscreenExit ?? DEFAULT_FULLSCREEN_EXIT),
  );
  const [paletteDraft, setPaletteDraft] = useState<ColorPalettePreset>(
    () => settings.colorPalette ?? DEFAULT_PALETTE_DRAFT,
  );
  const [paletteStatus, setPaletteStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [maxFolderDepth, setMaxFolderDepth] = useState(settings.maxFolderDepth);
  const [depthDraft, setDepthDraft] = useState(String(settings.maxFolderDepth));
  const [defaultEstMinutes, setDefaultEstMinutes] = useState(
    settings.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES,
  );
  const [estDraft, setEstDraft] = useState(
    String(settings.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES),
  );
  const [estStatus, setEstStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [estError, setEstError] = useState<string | null>(null);
  const [estimatePresets, setEstimatePresets] = useState<number[]>(
    () => normalizeTaskEstimatePresets(settings.taskEstimatePresets ?? DEFAULT_TASK_ESTIMATE_PRESETS),
  );
  const [presetsDraft, setPresetsDraft] = useState(
    () => normalizeTaskEstimatePresets(settings.taskEstimatePresets ?? DEFAULT_TASK_ESTIMATE_PRESETS).join(", "),
  );
  const [presetsStatus, setPresetsStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [presetsError, setPresetsError] = useState<string | null>(null);
  const [scrollHour, setScrollHour] = useState(
    settings.schedulingPrefs?.timelineScrollHour ?? DEFAULT_TIMELINE_SCROLL_HOUR,
  );
  const [scrollHourDraft, setScrollHourDraft] = useState(
    String(
      settings.schedulingPrefs?.timelineScrollHour ?? DEFAULT_TIMELINE_SCROLL_HOUR,
    ),
  );
  const [scrollHourStatus, setScrollHourStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [scrollHourError, setScrollHourError] = useState<string | null>(null);
  const [depthStatus, setDepthStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [depthError, setDepthError] = useState<string | null>(null);
  const [moduleStatus, setModuleStatus] = useState<"idle" | "saving" | "error">(
    "idle",
  );
  const [moduleError, setModuleError] = useState<string | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(
    () => new Set(),
  );

  function settingsHeading(label: string, sectionId: string) {
    const collapsed = collapsedSections.has(sectionId);
    return (
      <button
        id={sectionId}
        className={`settings-heading settings-collapse-toggle${collapsed ? " collapsed" : ""}`}
        type="button"
        aria-expanded={!collapsed}
        onClick={() =>
          setCollapsedSections((current) => {
            const next = new Set(current);
            if (next.has(sectionId)) next.delete(sectionId);
            else next.add(sectionId);
            return next;
          })
        }
      >
        <span>{label}</span>
        <span className="settings-collapse-arrow" aria-hidden>
          ▾
        </span>
      </button>
    );
  }

  const appLinks = MODULE_LINKS.filter((l) => {
    if (l.id === "knowledgeGraph") return isEnabled("notes") && isEnabled("knowledgeGraph");
    return isEnabled(l.id);
  });

  function refreshGoogleStatus() {
    void api.integrations
      .googleStatus()
      .then(setGoogleLink)
      .catch(() => setGoogleLink(null));
  }

  useEffect(() => {
    refreshGoogleStatus();
  }, []);

  useEffect(() => {
    void getWebPushStatus().then(setPushStatus);
  }, [notifPermission]);

  async function onEnableNotifications() {
    setPushBusy(true);
    setPushMessage(null);
    try {
      const next = await requestNotifPermission();
      if (next !== "granted") {
        setPushMessage(
          next === "denied"
            ? "Notifications blocked in browser settings."
            : "Permission not granted yet.",
        );
        return;
      }
      const result = await enableWebPush();
      setPushStatus(result.status);
      if (result.status === "subscribed") {
        setPushMessage("Background push enabled on this device.");
      } else if (result.message) {
        setPushMessage(result.message);
      }
    } finally {
      setPushBusy(false);
    }
  }

  async function onEnableBackgroundPush() {
    setPushBusy(true);
    setPushMessage(null);
    try {
      const result = await enableWebPush();
      setPushStatus(result.status);
      if (result.status === "subscribed") {
        setPushMessage("Background push enabled on this device.");
      } else if (result.message) {
        setPushMessage(result.message);
      }
    } finally {
      setPushBusy(false);
    }
  }

  useEffect(() => {
    const calendar = searchParams.get("calendar");
    if (!calendar) return;
    if (calendar === "connected") {
      setSyncMsg("Google Calendar connected — meetings will sync.");
      refreshGoogleStatus();
    } else if (calendar === "error") {
      const reason = searchParams.get("reason");
      setSyncMsg(
        reason === "email_mismatch"
          ? "Use the same Google account you signed in with."
          : reason === "scope_denied"
            ? "Calendar permission was not granted."
            : "Could not connect Google Calendar.",
      );
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const id = location.hash.replace(/^#/, "").trim();
    if (!id) return;
    const sectionId = settingsSectionIdForHash(id);
    if (sectionId) {
      setCollapsedSections((current) => {
        if (!current.has(sectionId)) return current;
        const next = new Set(current);
        next.delete(sectionId);
        return next;
      });
    }
    const timer = window.setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.classList.add("settings-search-flash");
      window.setTimeout(() => el.classList.remove("settings-search-flash"), 1600);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [location.hash]);

  useEffect(() => {
    if (prefs.theme === "system" || prefs.theme === "light" || prefs.theme === "dark") {
      setTheme(prefs.theme);
      setThemePreference(prefs.theme);
    }
    if (prefs.timeFormat === "12h" || prefs.timeFormat === "24h") {
      setTimeFormatState(prefs.timeFormat);
      setTimeFormat(prefs.timeFormat);
    }
    setFullscreenExit(parseFullscreenExit(prefs.fullscreenExit));
    applyFullscreenExit(parseFullscreenExit(prefs.fullscreenExit));
  }, [prefs.theme, prefs.timeFormat, prefs.fullscreenExit]);

  useEffect(() => {
    setPaletteDraft(settings.colorPalette ?? DEFAULT_PALETTE_DRAFT);
  }, [settings.colorPalette]);

  // Live preview while editing; restore saved preset when leaving Settings.
  const savedPaletteRef = useRef(settings.colorPalette);
  savedPaletteRef.current = settings.colorPalette;
  useEffect(() => {
    applyColorPalette(paletteDraft.enabled ? paletteDraft : null);
  }, [paletteDraft]);
  useEffect(() => {
    return () => {
      applyColorPalette(savedPaletteRef.current);
    };
  }, []);

  useEffect(() => {
    setMaxFolderDepth(settings.maxFolderDepth);
    setDepthDraft(String(settings.maxFolderDepth));
  }, [settings.maxFolderDepth]);

  useEffect(() => {
    const n = settings.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES;
    setDefaultEstMinutes(n);
    setEstDraft(String(n));
  }, [settings.defaultEstimatedMinutes]);

  useEffect(() => {
    const normalized = normalizeTaskEstimatePresets(
      settings.taskEstimatePresets ?? DEFAULT_TASK_ESTIMATE_PRESETS,
    );
    setEstimatePresets(normalized);
    setPresetsDraft(normalized.join(", "));
  }, [settings.taskEstimatePresets]);

  useEffect(() => {
    const n =
      settings.schedulingPrefs?.timelineScrollHour ?? DEFAULT_TIMELINE_SCROLL_HOUR;
    setScrollHour(n);
    setScrollHourDraft(String(n));
  }, [settings.schedulingPrefs?.timelineScrollHour]);

  async function savePalette() {
    setPaletteStatus("saving");
    try {
      await updateSettings({ colorPalette: paletteDraft });
      setPaletteStatus("saved");
    } catch {
      setPaletteStatus("error");
    }
  }

  async function clearPalette() {
    setPaletteStatus("saving");
    try {
      await updateSettings({ colorPalette: null });
      setPaletteDraft({ ...DEFAULT_PALETTE_DRAFT });
      setPaletteStatus("idle");
    } catch {
      setPaletteStatus("error");
    }
  }

  async function saveDepth() {
    const n = Number(depthDraft);
    if (
      !Number.isInteger(n) ||
      n < MIN_MAX_FOLDER_DEPTH ||
      n > MAX_MAX_FOLDER_DEPTH
    ) {
      setDepthError(
        `Enter a whole number between ${MIN_MAX_FOLDER_DEPTH} and ${MAX_MAX_FOLDER_DEPTH}.`,
      );
      setDepthStatus("error");
      return;
    }
    setDepthStatus("saving");
    setDepthError(null);
    try {
      const s = await updateSettings({ maxFolderDepth: n });
      setMaxFolderDepth(s.maxFolderDepth);
      setDepthDraft(String(s.maxFolderDepth));
      setDepthStatus("saved");
    } catch (err) {
      setDepthError(err instanceof Error ? err.message : "Save failed");
      setDepthStatus("error");
    }
  }

  async function saveDefaultEstimate() {
    const n = Number(estDraft);
    if (
      !Number.isInteger(n) ||
      n < MIN_DEFAULT_ESTIMATED_MINUTES ||
      n > MAX_DEFAULT_ESTIMATED_MINUTES
    ) {
      setEstError(
        `Enter a whole number between ${MIN_DEFAULT_ESTIMATED_MINUTES} and ${MAX_DEFAULT_ESTIMATED_MINUTES}.`,
      );
      setEstStatus("error");
      return;
    }
    setEstStatus("saving");
    setEstError(null);
    try {
      const s = await updateSettings({ defaultEstimatedMinutes: n });
      const saved = s.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES;
      setDefaultEstMinutes(saved);
      setEstDraft(String(saved));
      setEstStatus("saved");
    } catch (err) {
      setEstError(err instanceof Error ? err.message : "Save failed");
      setEstStatus("error");
    }
  }

  function parsePresetsDraft(raw: string): number[] | null {
    const parts = raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return null;
    const nums = parts.map((p) => Number(p));
    if (nums.some((n) => !Number.isFinite(n) || !Number.isInteger(n))) return null;
    return nums;
  }

  async function saveEstimatePresets() {
    const parsed = parsePresetsDraft(presetsDraft);
    if (!parsed) {
      setPresetsError("Enter numbers like: 15, 30, 60, 120, 180");
      setPresetsStatus("error");
      return;
    }
    if (parsed.length < MIN_TASK_PRESETS || parsed.length > MAX_TASK_PRESETS) {
      setPresetsError(`Use ${MIN_TASK_PRESETS}–${MAX_TASK_PRESETS} values.`);
      setPresetsStatus("error");
      return;
    }
    if (parsed.some((n) => n < MIN_TASK_ESTIMATE_PRESET || n > MAX_TASK_ESTIMATE_PRESET)) {
      setPresetsError(`Each value must be ${MIN_TASK_ESTIMATE_PRESET}–${MAX_TASK_ESTIMATE_PRESET}.`);
      setPresetsStatus("error");
      return;
    }
    if (new Set(parsed).size !== parsed.length) {
      setPresetsError("Duplicate values are not allowed.");
      setPresetsStatus("error");
      return;
    }
    setPresetsStatus("saving");
    setPresetsError(null);
    try {
      const sorted = [...parsed].sort((a, b) => a - b);
      const s = await updateSettings({ taskEstimatePresets: sorted });
      const saved = normalizeTaskEstimatePresets(s.taskEstimatePresets ?? DEFAULT_TASK_ESTIMATE_PRESETS);
      setEstimatePresets(saved);
      setPresetsDraft(saved.join(", "));
      setPresetsStatus("saved");
    } catch (err) {
      setPresetsError(err instanceof Error ? err.message : "Save failed");
      setPresetsStatus("error");
    }
  }

  async function saveTimelineScrollHour() {
    const n = Number(scrollHourDraft);
    if (!Number.isInteger(n) || n < 0 || n > 23) {
      setScrollHourError("Enter a whole hour from 0 to 23.");
      setScrollHourStatus("error");
      return;
    }
    setScrollHourStatus("saving");
    setScrollHourError(null);
    try {
      const s = await updateSettings({
        schedulingPrefs: { timelineScrollHour: n },
      });
      const saved =
        s.schedulingPrefs?.timelineScrollHour ?? DEFAULT_TIMELINE_SCROLL_HOUR;
      setScrollHour(saved);
      setScrollHourDraft(String(saved));
      setScrollHourStatus("saved");
    } catch (err) {
      setScrollHourError(err instanceof Error ? err.message : "Save failed");
      setScrollHourStatus("error");
    }
  }

  async function toggleModule(id: ToggleableModuleId, enabled: boolean) {
    setModuleStatus("saving");
    setModuleError(null);
    try {
      await updateSettings({
        enabledModules: { [id]: enabled },
      });
      setModuleStatus("idle");
    } catch (err) {
      setModuleError(err instanceof Error ? err.message : "Save failed");
      setModuleStatus("error");
    }
  }

  const coreToggleable = TOGGLEABLE_CORE_MODULES;
  const optional = OPTIONAL_MODULES;

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Appearance, modules, and workspace preferences.</p>
        </div>
      </header>

      <section className="settings-section">
        {settingsHeading("Account", "account")}
        {isLocalMode() ? (
          <>
            <p className="settings-desc">
              You are using <strong>Local</strong> — no account. Tasks, notes,
              calendar, and work stay in this browser. Clearing site data erases
              them — use Local backup below, or{" "}
              <Link to="/login">sign in</Link> for cloud sync.
            </p>
            <Link className="btn secondary" to="/login">
              Sign in
            </Link>
          </>
        ) : (
          <p className="settings-desc">
            Signed in. Data is stored on the Planner server. Sign out to return
            to Local storage on this device (a separate copy).
          </p>
        )}
      </section>

      {appLinks.length > 0 && (
        <section className="settings-section">
          {settingsHeading("Open", "open")}
          <p className="settings-desc">
            Extra surfaces (also listed when you enable modules below).
          </p>
          <div className="settings-app-links">
            {appLinks.map((l) => (
              <Link key={l.to} className="btn secondary" to={l.to}>
                {l.label}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="settings-section settings-section-spaced">
        {settingsHeading("General · Theme", "theme")}
        <p className="settings-desc">
          Choose how DMS Planner looks. Preference is saved on this device.
        </p>

        <fieldset className="theme-fieldset">
          <legend className="sr-only">Theme</legend>
          {THEME_OPTIONS.map((opt) => (
            <label
              key={opt.value}
              className={`theme-option${theme === opt.value ? " selected" : ""}`}
            >
              <input
                type="radio"
                name="theme"
                value={opt.value}
                checked={theme === opt.value}
                onChange={() => {
                  setTheme(opt.value);
                  setThemePreference(opt.value);
                  void patchUiPrefs({ theme: opt.value });
                }}
              />
              <span className="theme-option-text">
                <span className="theme-option-label">{opt.label}</span>
                <span className="theme-option-hint">{opt.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div id="time-format" className="settings-field settings-field-spaced">
          <h3 className="settings-subheading">Time format</h3>
          <p className="settings-desc">
            Clock labels on Calendar and Planner. Saved to your account.
          </p>
          <fieldset className="theme-fieldset">
            <legend className="sr-only">Time format</legend>
            {TIME_FORMAT_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className={`theme-option${timeFormat === opt.value ? " selected" : ""}`}
              >
                <input
                  type="radio"
                  name="time-format"
                  value={opt.value}
                  checked={timeFormat === opt.value}
                  onChange={() => {
                    setTimeFormatState(opt.value);
                    setTimeFormat(opt.value);
                    void patchUiPrefs({ timeFormat: opt.value });
                  }}
                />
                <span className="theme-option-text">
                  <span className="theme-option-label">{opt.label}</span>
                  <span className="theme-option-hint">{opt.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>

        <div id="color-palette" className="settings-field settings-field-spaced">
          <h3 className="settings-subheading">Custom palette</h3>
          <p className="settings-desc">
            Pick RGB colors for one personal preset. Saved to your account — not
            just this device.
          </p>
          <ColorPaletteEditor
            value={paletteDraft}
            onChange={(next) => {
              setPaletteDraft(next);
              setPaletteStatus("idle");
            }}
            onSave={() => void savePalette()}
            onClear={() => void clearPalette()}
            saving={paletteStatus === "saving"}
            status={
              paletteStatus === "saved"
                ? "saved"
                : paletteStatus === "error"
                  ? "error"
                  : "idle"
            }
          />
        </div>
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("Notes · Fullscreen", "notes-fullscreen")}
        <p className="settings-desc">
          Where the Exit fullscreen chip sits on notes and Excalidraw boards.
          Default is the bottom edge so it stays clear of Excalidraw’s top
          tools.
        </p>
        <fieldset className="theme-fieldset">
          <legend className="sr-only">Exit fullscreen position</legend>
          {FULLSCREEN_EXIT_OPTIONS.map((opt) => (
            <label
              key={opt.value}
              className={`theme-option${fullscreenExit === opt.value ? " selected" : ""}`}
            >
              <input
                type="radio"
                name="fullscreen-exit"
                value={opt.value}
                checked={fullscreenExit === opt.value}
                onChange={() => {
                  setFullscreenExit(opt.value);
                  applyFullscreenExit(opt.value);
                  void patchUiPrefs({ fullscreenExit: opt.value });
                }}
              />
              <span className="theme-option-text">
                <span className="theme-option-label">{opt.label}</span>
                <span className="theme-option-hint">{opt.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("General · Navigation", "navigation")}
        <p className="settings-desc">
          Left menu behavior. Saved to your account.
        </p>
        <div className="settings-field">
          <label
            className={`module-toggle${navReorderEnabled ? " on" : ""}`}
            htmlFor="nav-reorder"
          >
            <input
              id="nav-reorder"
              type="checkbox"
              checked={navReorderEnabled}
              onChange={(e) => setNavReorderEnabled(e.target.checked)}
            />
            <span className="module-toggle-text">
              <span className="module-toggle-label">
                Allow dragging to reorder menu items
              </span>
              <span className="module-toggle-hint">
                Off by default so clicks don’t start a drag. Turn on when you
                want to rearrange the sidebar.
              </span>
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("Modules", "modules")}
        <p className="settings-desc">
          Turn product surfaces on or off. Tasks, Calendar, Planner, and Work stay
          available. Optional modules stay hidden until enabled.
        </p>

        <div className="module-list">
          <div className="section-label">Core</div>
          {coreToggleable.map((id) => (
            <ModuleToggle
              key={id}
              id={id}
              enabled={settings.enabledModules[id] ?? DEFAULT_ENABLED_MODULES[id]}
              disabled={moduleStatus === "saving"}
              onChange={(v) => void toggleModule(id, v)}
            />
          ))}
          <div className="section-label">Optional</div>
          {optional.map((id) => (
            <ModuleToggle
              key={id}
              id={id}
              enabled={settings.enabledModules[id] ?? DEFAULT_ENABLED_MODULES[id]}
              disabled={moduleStatus === "saving"}
              onChange={(v) => void toggleModule(id, v)}
            />
          ))}
        </div>
        {moduleError && <p className="settings-field-error">{moduleError}</p>}
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("Work Mode", "work-mode")}
        <p className="settings-desc">
          Track actual work from Start Work in Planner, Calendar, Today, or{" "}
          <Link to="/work">Work</Link>. Default goals are 4 hours/day and 20
          hours/week. Pause when you step away — paused time is not logged.
          Closed intervals become calendar blocks and copy/export as a
          timesheet.
        </p>
      </section>

      {isEnabled("flashcards") && (
        <section className="settings-section settings-section-spaced">
          {settingsHeading("Flashcards", "flashcards")}
          <p className="settings-desc">
            Control the due-count badge on Flashcards in the nav and phone tabs.
          </p>
          <div className="settings-field">
            <label
              className={`module-toggle${showFlashcardBadge ? " on" : ""}`}
              htmlFor="flash-nav-badge"
            >
              <input
                id="flash-nav-badge"
                type="checkbox"
                checked={showFlashcardBadge}
                onChange={(e) => setShowFlashcardBadge(e.target.checked)}
              />
              <span className="module-toggle-text">
                <span className="module-toggle-label">
                  Show due-count badge on Flashcards
                </span>
                <span className="module-toggle-hint">
                  Number icon when cards are due for review. On by default.
                  Saved to your account.
                </span>
              </span>
            </label>
          </div>
        </section>
      )}

      <section className="settings-section settings-section-spaced">
        {settingsHeading("General · Platforms", "platforms")}
        <p className="settings-desc">
          Same account, different jobs: iPad PWA is the Notes studio (Add to
          Home Screen); Android is a companion for Today / Capture / Schedule;
          Ubuntu Tauri is the always-on desktop shell of this web UI.
        </p>
        <PlatformsInstallHelp client={detectClientPlatform()} />
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("General · Notifications", "notifications")}
        <p className="settings-desc">
          Background push needs a tap on this device so Chrome/iOS can
          register it. Use the banner, or Enable below. iPhone/iPad: open the
          Home Screen app first. Then Test reminder (10s) with the PWA fully
          closed.
        </p>
        {notifPermission === "unsupported" ? (
          <p className="settings-field-hint">
            {shouldOfferIosInstall(detectClientPlatform())
              ? "On iPhone/iPad, add DMS Planner to your Home Screen first — Safari tabs cannot show notifications."
              : "This browser does not support the Notification API."}
          </p>
        ) : (
          <div className="settings-field">
            {shouldOfferIosInstall(detectClientPlatform()) && (
              <p className="settings-field-hint" style={{ marginBottom: 10 }}>
                Install to Home Screen (Share → Add to Home Screen), open from
                the icon, then tap once so the notification prompt can appear.
              </p>
            )}
            <p className="settings-field-hint" style={{ marginBottom: 10 }}>
              Status:{" "}
              {notifPermission === "granted"
                ? pushStatus === "subscribed"
                  ? "Enabled — background push registered on this device"
                  : "Enabled — alerts while open; background push is retrying"
                : notifPermission === "denied"
                  ? "Blocked — allow notifications in browser / OS settings for this site, then reload"
                  : "Not enabled yet"}
            </p>
            {pushMessage && (
              <p className="settings-field-hint" style={{ marginBottom: 10 }}>
                {pushMessage}
              </p>
            )}
            {notifPermission !== "granted" && notifPermission !== "denied" && (
              <button
                type="button"
                className="btn"
                disabled={pushBusy}
                onClick={() => void onEnableNotifications()}
              >
                {pushBusy ? "Enabling…" : "Enable notifications"}
              </button>
            )}
            {notifPermission === "denied" && (
              <p className="settings-field-hint">
                Open your browser or OS site settings for this origin, set
                Notifications to Allow, then return and reload.
              </p>
            )}
            {notifPermission === "granted" && (
              <>
                {pushStatus !== "subscribed" && webPushSupported() && (
                  <button
                    type="button"
                    className="btn"
                    disabled={pushBusy}
                    style={{ marginRight: 8, marginBottom: 8 }}
                    onClick={() => void onEnableBackgroundPush()}
                  >
                    {pushBusy ? "Enabling…" : "Retry background push"}
                  </button>
                )}
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => {
                    void (async () => {
                      try {
                        const reg = await navigator.serviceWorker?.ready;
                        if (reg?.showNotification) {
                          await reg.showNotification("DMS Planner", {
                            body: "Notifications are working on this device.",
                            tag: "dms-test",
                            icon: "/icon-192.png",
                            badge: "/icon-192.png",
                          });
                        } else {
                          new Notification("DMS Planner", {
                            body: "Notifications are working on this device.",
                            icon: "/icon-192.png",
                          });
                        }
                      } catch (err) {
                        alert(
                          err instanceof Error
                            ? err.message
                            : "Could not show a test notification",
                        );
                      }
                    })();
                  }}
                >
                  Send test notification
                </button>
                <button
                  type="button"
                  className="btn secondary"
                  style={{ marginLeft: 8 }}
                  onClick={() => {
                    void (async () => {
                      try {
                        const result = await enableWebPush({
                          requestPermission: true,
                        });
                        setPushStatus(result.status);
                        const fireAt = new Date(
                          Date.now() + 10_000,
                        ).toISOString();
                        await api.reminders.create({
                          title: "Test reminder",
                          fireAt,
                          minutesBefore: 0,
                          objectType: "standalone",
                        });
                        if (result.status === "subscribed") {
                          alert(
                            "Test reminder set for ~10 seconds. Close the PWA completely — you should get a system notification without opening the app.",
                          );
                        } else {
                          alert(
                            `Test reminder set, but closed-app push is not registered yet (${result.message || result.status}). You will see it when you open the app.`,
                          );
                        }
                      } catch (err) {
                        alert(
                          err instanceof Error
                            ? err.message
                            : "Could not create test reminder",
                        );
                      }
                    })();
                  }}
                >
                  Test reminder (10s)
                </button>
              </>
            )}
          </div>
        )}
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("Calendar & Planner", "calendar-planner")}
        <p className="settings-desc">
          Hour lines are always shown. Optional lighter lines between hours are
          off by default — turn them on and choose how many per hour.
        </p>
        <div id="timeline-scroll" className="settings-field">
          <label htmlFor="timeline-scroll-hour">Timeline starts at</label>
          <div className="settings-field-row">
            <label className="input-with-suffix">
              <input
                id="timeline-scroll-hour"
                className="input"
                type="number"
                min={0}
                max={23}
                value={scrollHourDraft}
                onChange={(e) => {
                  setScrollHourDraft(e.target.value);
                  setScrollHourStatus("idle");
                  setScrollHourError(null);
                }}
              />
              <span className="input-suffix" aria-hidden>
                :00
              </span>
            </label>
            <button
              className="btn"
              type="button"
              disabled={
                scrollHourStatus === "saving" ||
                scrollHourDraft === String(scrollHour)
              }
              onClick={() => void saveTimelineScrollHour()}
            >
              {scrollHourStatus === "saving" ? "Saving…" : "Save"}
            </button>
          </div>
          <p className="settings-field-hint">
            Calendar and Planner open scrolled to this hour (0–23). Default:{" "}
            {DEFAULT_TIMELINE_SCROLL_HOUR}:00. Saved to your account.
          </p>
          {scrollHourStatus === "saved" && (
            <p className="settings-field-hint">Saved.</p>
          )}
          {scrollHourError && (
            <p className="error-text">{scrollHourError}</p>
          )}
        </div>
        <div id="calendar-minor" className="settings-field">
          <label htmlFor="cal-minor-ticks">Lines between hours</label>
          <select
            id="cal-minor-ticks"
            className="select"
            value={minorPerHour}
            onChange={(e) =>
              setMinorPerHour(Number(e.target.value) as CalendarMinorPerHour)
            }
          >
            {CALENDAR_MINOR_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} — {opt.hint}
              </option>
            ))}
          </select>
          <p className="settings-field-hint">
            Saved to your account. Applies to Calendar and Planner day grids.
          </p>
        </div>
        <div id="calendar-sources" className="settings-field">
          <label
            className={`module-toggle${showCalendarSources ? " on" : ""}`}
            htmlFor="cal-show-sources"
          >
            <input
              id="cal-show-sources"
              type="checkbox"
              checked={showCalendarSources}
              onChange={(e) => setShowCalendarSources(e.target.checked)}
            />
            <span className="module-toggle-text">
              <span className="module-toggle-label">
                Show synced calendars on Calendar page
              </span>
              <span className="module-toggle-hint">
                Toggle strip at the top to show or hide each calendar. Off by
                default. Saved to your account.
              </span>
            </span>
          </label>
        </div>
        <div id="block-time" className="settings-field">
          <label
            className={`module-toggle${showBlockTime ? " on" : ""}`}
            htmlFor="cal-show-block-time"
          >
            <input
              id="cal-show-block-time"
              type="checkbox"
              checked={showBlockTime}
              onChange={(e) => setShowBlockTime(e.target.checked)}
            />
            <span className="module-toggle-text">
              <span className="module-toggle-label">
                Show time on scheduled blocks
              </span>
              <span className="module-toggle-hint">
                Prints start–end inside Calendar and Planner blocks. Off by
                default — position on the grid already shows when they are.
                Hover still shows the time. Saved to your account.
              </span>
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("Tasks", "tasks")}
        <p className="settings-desc">
          Default time estimate used when you add a task quickly. Saved to your
          account.
        </p>
        <div id="quick-add" className="settings-field">
          <label
            className={`module-toggle${showQuickAddFab ? " on" : ""}`}
            htmlFor="show-quick-add-fab"
          >
            <input
              id="show-quick-add-fab"
              type="checkbox"
              checked={showQuickAddFab}
              onChange={(e) => setShowQuickAddFab(e.target.checked)}
            />
            <span className="module-toggle-text">
              <span className="module-toggle-label">
                Show Quick Add
              </span>
              <span className="module-toggle-hint">
                Floating + on mobile (tap or drag up-right for a task, drag
                up-left for a reminder), Quick Add in the menu with T/R
                buttons, and the T (task) / R (reminder) shortcuts. Off by
                choice — you can still add tasks on the Tasks page. Saved to
                your account.
              </span>
            </span>
          </label>
        </div>
        <div id="default-estimate" className="settings-field">
          <label htmlFor="default-est-minutes">
            Default estimate (minutes)
          </label>
          <div className="settings-field-row">
            <label className="input-with-suffix">
              <input
                id="default-est-minutes"
                className="input"
                type="number"
                min={MIN_DEFAULT_ESTIMATED_MINUTES}
                max={MAX_DEFAULT_ESTIMATED_MINUTES}
                value={estDraft}
                onChange={(e) => {
                  setEstDraft(e.target.value);
                  setEstStatus("idle");
                  setEstError(null);
                }}
              />
              <span className="input-suffix" aria-hidden>
                min
              </span>
            </label>
            <button
              className="btn"
              type="button"
              disabled={
                estStatus === "saving" ||
                estDraft === String(defaultEstMinutes)
              }
              onClick={() => void saveDefaultEstimate()}
            >
              {estStatus === "saving" ? "Saving…" : "Save"}
            </button>
          </div>
          <p className="settings-field-hint">
            Default: {DEFAULT_ESTIMATED_MINUTES} min. Current:{" "}
            {defaultEstMinutes} min.
          </p>
          {estStatus === "saved" && (
            <p className="settings-field-hint">Saved.</p>
          )}
          {estError && <p className="error-text">{estError}</p>}
        </div>
        <div id="estimate-presets" className="settings-field settings-field-spaced">
          <label htmlFor="estimate-presets-input">Quick estimate options (minutes)</label>
          <p className="settings-desc">
            Tap-one choices when setting a task’s length. Comma-separated, {MIN_TASK_ESTIMATE_PRESET}–{MAX_TASK_ESTIMATE_PRESET} minutes, {MIN_TASK_PRESETS}–{MAX_TASK_PRESETS} values. Default: {DEFAULT_TASK_ESTIMATE_PRESETS.join(", ")}.
          </p>
          <div className="settings-field-row">
            <input
              id="estimate-presets-input"
              className="input"
              value={presetsDraft}
              placeholder="15, 30, 60, 120, 180"
              onChange={(e) => {
                setPresetsDraft(e.target.value);
                setPresetsStatus("idle");
                setPresetsError(null);
              }}
            />
            <button
              className="btn"
              type="button"
              disabled={presetsStatus === "saving" || presetsDraft === estimatePresets.join(", ")}
              onClick={() => void saveEstimatePresets()}
            >
              {presetsStatus === "saving" ? "Saving…" : "Save"}
            </button>
            <button
              className="btn secondary"
              type="button"
              disabled={presetsStatus === "saving"}
              onClick={() => {
                const reset = [...DEFAULT_TASK_ESTIMATE_PRESETS].join(", ");
                setPresetsDraft(reset);
                setPresetsStatus("idle");
                setPresetsError(null);
              }}
              title="Reset to 15, 30, 60, 120, 180"
            >
              Reset
            </button>
          </div>
          <div className="settings-presets-preview" style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 6 }}>
            {parsePresetsDraft(presetsDraft)?.map((m) => (
              <span key={m} className="estimate-preset-chip" style={{ padding: "4px 8px", borderRadius: 999, border: "1px solid var(--line, #e5e7eb)", fontSize: 13 }}>
                {formatEstimatePresetLabel(m)}
              </span>
            ))}
          </div>
          <p className="settings-field-hint">
            Current: {estimatePresets.map(formatEstimatePresetLabel).join(" · ")}.
          </p>
          {presetsStatus === "saved" && <p className="settings-field-hint">Saved.</p>}
          {presetsError && <p className="error-text">{presetsError}</p>}
        </div>
        <div id="search-completed" className="settings-field settings-field-spaced">
          <label
            className={`module-toggle${prefs.searchIncludeCompleted ? " on" : ""}`}
            htmlFor="search-include-completed"
          >
            <input
              id="search-include-completed"
              type="checkbox"
              checked={Boolean(prefs.searchIncludeCompleted)}
              onChange={(e) =>
                void patchUiPrefs({ searchIncludeCompleted: e.target.checked })
              }
            />
            <span className="module-toggle-text">
              <span className="module-toggle-label">
                Include completed tasks in search
              </span>
              <span className="module-toggle-hint">
                Off by default. The / search overlay skips finished tasks unless
                you turn this on. Saved to your account.
              </span>
            </span>
          </label>
        </div>
        <div id="search-deleted" className="settings-field">
          <label
            className={`module-toggle${prefs.searchIncludeDeleted ? " on" : ""}`}
            htmlFor="search-include-deleted"
          >
            <input
              id="search-include-deleted"
              type="checkbox"
              checked={Boolean(prefs.searchIncludeDeleted)}
              onChange={(e) =>
                void patchUiPrefs({ searchIncludeDeleted: e.target.checked })
              }
            />
            <span className="module-toggle-text">
              <span className="module-toggle-label">
                Include deleted tasks in search
              </span>
              <span className="module-toggle-hint">
                Off by default. Trashed tasks stay out of / search unless you
                turn this on. Saved to your account.
              </span>
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("Tasks · Folders", "task-folders")}
        <p className="settings-desc">
          Nesting limits and how folder views list tasks.
        </p>

        <div id="include-descendants" className="settings-field">
          <label
            className={`module-toggle${folderIncludeDescendants ? " on" : ""}`}
            htmlFor="folder-include-descendants"
          >
            <input
              id="folder-include-descendants"
              type="checkbox"
              checked={folderIncludeDescendants}
              onChange={(e) => setFolderIncludeDescendants(e.target.checked)}
            />
            <span className="module-toggle-text">
              <span className="module-toggle-label">
                Include tasks from subfolders
              </span>
              <span className="module-toggle-hint">
                When off (default), opening a folder shows only tasks in that
                folder — not nested ones. Saved to your account.
              </span>
            </span>
          </label>
        </div>

        <div id="location-path" className="settings-field settings-field-spaced">
          <label
            className={`module-toggle${showTaskLocationPath ? " on" : ""}`}
            htmlFor="show-task-location-path"
          >
            <input
              id="show-task-location-path"
              type="checkbox"
              checked={showTaskLocationPath}
              onChange={(e) => setShowTaskLocationPath(e.target.checked)}
            />
            <span className="module-toggle-text">
              <span className="module-toggle-label">
                Show project / folder path on tasks and blocks
              </span>
              <span className="module-toggle-hint">
                Adds a location line under task titles, scheduled blocks, and reminders in
                Planner, Calendar, and Reminders (e.g. Project · Folder / Subfolder). Off
                by default. Saved to your account.
              </span>
            </span>
          </label>
        </div>

        <div id="max-depth" className="settings-field settings-field-spaced">
          <label htmlFor="max-folder-depth">Maximum folder nesting depth</label>
          <p className="settings-desc">
            Root folders count as depth 1. Saved to your account.
          </p>
          <div className="settings-field-row">
            <input
              id="max-folder-depth"
              className="input"
              type="number"
              min={MIN_MAX_FOLDER_DEPTH}
              max={MAX_MAX_FOLDER_DEPTH}
              value={depthDraft}
              onChange={(e) => {
                setDepthDraft(e.target.value);
                setDepthStatus("idle");
                setDepthError(null);
              }}
            />
            <button
              className="btn"
              type="button"
              disabled={
                depthStatus === "saving" ||
                depthDraft === String(maxFolderDepth)
              }
              onClick={() => void saveDepth()}
            >
              {depthStatus === "saving" ? "Saving…" : "Save"}
            </button>
          </div>
          <p className="settings-field-hint">
            Allowed range: {MIN_MAX_FOLDER_DEPTH}–{MAX_MAX_FOLDER_DEPTH}. Default:{" "}
            {DEFAULT_MAX_FOLDER_DEPTH}. Current: {maxFolderDepth}.
          </p>
          {depthStatus === "saved" && (
            <p className="settings-field-ok">Saved.</p>
          )}
          {depthError && <p className="settings-field-error">{depthError}</p>}
        </div>
      </section>

      <EntityTaskColorsSettings />

      {isEnabled("areas") && <LifeAreasSettings />}

      <section className="settings-section">
        {settingsHeading("Calendar · Google", "google-calendar")}
        <p className="settings-desc">
          Optional. Sign-in with Google does not request Calendar. Connect only
          if you want meetings and Google calendars in Planner (you may see
          Google’s unverified-app warning for this step until Calendar is
          verified).
        </p>
        {googleLink?.calendarNeedsReauth ? (
          <p className="settings-field-error">
            Google Calendar access expired
            {googleLink.email ? ` for ${googleLink.email}` : ""}. Reconnect so
            new and deleted Google events can sync.
          </p>
        ) : googleLink?.calendarLinked ? (
          <p className="settings-field-hint">
            Connected
            {googleLink.email ? ` as ${googleLink.email}` : ""}. Sync pulls the
            last 14 days through the next 180 days, then stays current in the
            background.
          </p>
        ) : (
          <p className="settings-field-hint">
            {googleLink?.linked
              ? "Google sign-in is linked, but Calendar is not connected yet."
              : "Sign in with Google first, then connect Calendar here."}
          </p>
        )}
        <div className="settings-field-row" style={{ flexWrap: "wrap", gap: 8 }}>
          {(!googleLink?.calendarLinked || googleLink.calendarNeedsReauth) && (
            <button
              className="btn"
              type="button"
              disabled={!getUserId()}
              onClick={() => {
                const uid = getUserId();
                if (!uid) return;
                window.location.href = "/auth/google/calendar";
              }}
            >
              {googleLink?.calendarNeedsReauth
                ? "Reconnect Google Calendar"
                : "Connect Google Calendar"}
            </button>
          )}
          {googleLink?.calendarLinked && !googleLink.calendarNeedsReauth && (
            <button
              className="btn secondary"
              type="button"
              disabled={!getUserId()}
              onClick={() => {
                const uid = getUserId();
                if (!uid) return;
                window.location.href = "/auth/google/calendar";
              }}
            >
              Reconnect
            </button>
          )}
          <button
            className="btn secondary"
            type="button"
            disabled={
              googleSync.isPending ||
              !googleLink?.calendarLinked ||
              Boolean(googleLink.calendarNeedsReauth)
            }
            onClick={() => {
              setSyncMsg(null);
              void googleSync
                .mutateAsync(defaultGoogleSyncRange())
                .then((r) => {
                  const extra =
                    r.calendarErrors && r.calendarErrors.length > 0
                      ? ` · ${r.calendarErrors.length} calendar(s) skipped`
                      : "";
                  setSyncMsg(
                    `Synced ${r.calendars} calendars · ${r.eventsSynced} events${extra}`,
                  );
                })
                .catch((err) => {
                  setSyncMsg(
                    err instanceof Error
                      ? err.message
                      : "Sync failed — connect Google Calendar first.",
                  );
                });
            }}
          >
            {googleSync.isPending ? "Syncing…" : "Sync Google calendars"}
          </button>
        </div>
        {syncMsg && <p className="settings-field-hint">{syncMsg}</p>}
        <p className="settings-field-hint">
          Planner pulls Google in the background once Calendar is connected.
          Use Sync if something is missing right now.
        </p>
        <p className="settings-field-hint">
          To revoke Google access, use{" "}
          <a
            href="https://myaccount.google.com/permissions"
            rel="noopener noreferrer"
            target="_blank"
          >
            Google Account permissions
          </a>
          .
        </p>
      </section>

      <SessionsSettings heading={settingsHeading("Account · Sessions & API tokens", "sessions")} />

      <section className="settings-section settings-section-spaced">
        {settingsHeading("General · Local backup", "local-backup")}
        <LocalBackupSettings />
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("General · Trash", "trash")}
        <p className="settings-desc">
          Restore deleted tasks and calendar events, or remove them permanently.
        </p>
        <Link className="btn secondary" to="/trash">
          Open trash
        </Link>
      </section>

      <section className="settings-section settings-section-spaced">
        {settingsHeading("General · Legal", "legal")}
        <p className="settings-desc">
          How we handle account and calendar data for this deployment.
        </p>
        <p className="settings-legal-links">
          <Link to="/help">Help</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/privacy/">Privacy Policy</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/terms/">Terms of Service</Link>
        </p>
      </section>
    </div>
  );
}

function ModuleToggle({
  id,
  enabled,
  disabled,
  onChange,
}: {
  id: ToggleableModuleId;
  enabled: boolean;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const meta = MODULE_META[id];
  return (
    <label id={`module-${id}`} className={`module-toggle${enabled ? " on" : ""}`}>
      <input
        type="checkbox"
        checked={enabled}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="module-toggle-text">
        <span className="module-toggle-label">
          {meta.label}
          {meta.optional ? (
            <span className="module-optional">Optional</span>
          ) : null}
        </span>
        <span className="module-toggle-hint">{meta.description}</span>
      </span>
    </label>
  );
}
