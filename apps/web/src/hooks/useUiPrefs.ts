import { useCallback } from "react";
import type { UiPrefs } from "@dms/shared";
import { useModules } from "../lib/modules";

/** Read account UI prefs and patch them (merged on the server). */
export function useUiPrefs() {
  const { settings, updateSettings, loading } = useModules();
  const prefs = settings.uiPrefs ?? {};

  const patchUiPrefs = useCallback(
    async (partial: UiPrefs) => {
      const next = await updateSettings({
        uiPrefs: {
          ...(settings.uiPrefs ?? {}),
          ...partial,
          entityTaskColors:
            partial.entityTaskColors !== undefined
              ? partial.entityTaskColors
              : settings.uiPrefs?.entityTaskColors,
        },
      });
      return next.uiPrefs ?? {};
    },
    [settings.uiPrefs, updateSettings],
  );

  return { prefs, patchUiPrefs, loading, settings } as const;
}
