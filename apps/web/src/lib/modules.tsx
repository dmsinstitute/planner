import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_ENABLED_MODULES,
  DEFAULT_ESTIMATED_MINUTES,
  DEFAULT_MAX_FOLDER_DEPTH,
  DEFAULT_TASK_ESTIMATE_PRESETS,
  isModuleEnabled,
  normalizeTaskEstimatePresets,
  type EnabledModules,
  type ModuleId,
  type UpdateUserSettingsInput,
  type UserSettings,
} from "@dms/shared";
import { api } from "../api/client";
import { applyColorPalette } from "./colorPalette";
import {
  collectLocalUiPrefs,
  mirrorUiPrefsToLocal,
  uiPrefsHasAny,
} from "./uiPrefsLocal";
import { applyTheme, type ThemePreference } from "./theme";
import {
  applyFullscreenExit,
  parseFullscreenExit,
} from "./fullscreenExit";

type ModuleContextValue = {
  settings: UserSettings;
  loading: boolean;
  isEnabled: (id: ModuleId) => boolean;
  refresh: () => Promise<void>;
  updateSettings: (body: UpdateUserSettingsInput) => Promise<UserSettings>;
};

const DEFAULT_SETTINGS: UserSettings = {
  maxFolderDepth: DEFAULT_MAX_FOLDER_DEPTH,
  defaultEstimatedMinutes: DEFAULT_ESTIMATED_MINUTES,
  taskEstimatePresets: [...DEFAULT_TASK_ESTIMATE_PRESETS],
  enabledModules: { ...DEFAULT_ENABLED_MODULES },
  kanbanPrefs: null,
  schedulingPrefs: null,
  colorPalette: null,
  uiPrefs: null,
};

const ModuleContext = createContext<ModuleContextValue | null>(null);

function normalizeSettings(s: UserSettings): UserSettings {
  return {
    maxFolderDepth: s.maxFolderDepth,
    defaultEstimatedMinutes:
      s.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES,
    taskEstimatePresets: s.taskEstimatePresets
      ? normalizeTaskEstimatePresets(s.taskEstimatePresets)
      : [...DEFAULT_TASK_ESTIMATE_PRESETS],
    enabledModules: {
      ...DEFAULT_ENABLED_MODULES,
      ...(s.enabledModules as Partial<EnabledModules>),
    },
    kanbanPrefs: s.kanbanPrefs ?? null,
    schedulingPrefs: s.schedulingPrefs ?? null,
    colorPalette: s.colorPalette ?? null,
    uiPrefs: s.uiPrefs ?? null,
  };
}

function applyUiPrefsSideEffects(prefs: UserSettings["uiPrefs"]) {
  applyFullscreenExit(parseFullscreenExit(prefs?.fullscreenExit));
  if (!prefs) return;
  mirrorUiPrefsToLocal(prefs);
  if (prefs.theme) applyTheme(prefs.theme as ThemePreference);
  if (prefs.timeFormat) {
    try {
      document.documentElement.dataset.timeFormat = prefs.timeFormat;
    } catch {
      /* ignore */
    }
  }
  window.dispatchEvent(new Event("dms-ui-prefs"));
}

export function ModuleProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const migratedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const s = await api.settings.get();
      const next = normalizeSettings(s);
      setSettings(next);
      applyColorPalette(next.colorPalette);
      applyUiPrefsSideEffects(next.uiPrefs);
    } catch {
      setSettings(DEFAULT_SETTINGS);
      applyColorPalette(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateSettings = useCallback(async (body: UpdateUserSettingsInput) => {
    const s = await api.settings.update(body);
    const next = normalizeSettings(s);
    setSettings(next);
    if (body.colorPalette !== undefined) {
      applyColorPalette(next.colorPalette);
    }
    if (body.uiPrefs !== undefined) {
      applyUiPrefsSideEffects(next.uiPrefs);
    }
    return next;
  }, []);

  // One-time migrate device-local prefs → account when account has none.
  useEffect(() => {
    if (loading || migratedRef.current) return;
    migratedRef.current = true;
    if (uiPrefsHasAny(settings.uiPrefs)) return;
    const local = collectLocalUiPrefs();
    if (!uiPrefsHasAny(local)) return;
    void updateSettings({ uiPrefs: local }).catch(() => {
      migratedRef.current = false;
    });
  }, [loading, settings.uiPrefs, updateSettings]);

  const isEnabled = useCallback(
    (id: ModuleId) =>
      isModuleEnabled(
        {
          ...DEFAULT_ENABLED_MODULES,
          ...(settings.enabledModules as Partial<EnabledModules>),
        },
        id,
      ),
    [settings.enabledModules],
  );

  const value = useMemo(
    () => ({ settings, loading, isEnabled, refresh, updateSettings }),
    [settings, loading, isEnabled, refresh, updateSettings],
  );

  return (
    <ModuleContext.Provider value={value}>{children}</ModuleContext.Provider>
  );
}

export function useModules(): ModuleContextValue {
  const ctx = useContext(ModuleContext);
  if (!ctx) {
    throw new Error("useModules must be used within ModuleProvider");
  }
  return ctx;
}

export function useEnabledModules(): EnabledModules {
  const { settings } = useModules();
  return {
    ...DEFAULT_ENABLED_MODULES,
    ...(settings.enabledModules as Partial<EnabledModules>),
  };
}
