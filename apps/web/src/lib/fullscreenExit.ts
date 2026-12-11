import type { UiPrefs } from "@dms/shared";

export type FullscreenExitPos = NonNullable<UiPrefs["fullscreenExit"]>;

export const DEFAULT_FULLSCREEN_EXIT: FullscreenExitPos = "bottom";

export const FULLSCREEN_EXIT_OPTIONS: {
  value: FullscreenExitPos;
  label: string;
  hint: string;
}[] = [
  {
    value: "bottom",
    label: "Bottom",
    hint: "Center of the bottom edge (default)",
  },
  {
    value: "left",
    label: "Left",
    hint: "Middle of the left edge",
  },
  {
    value: "right",
    label: "Right",
    hint: "Middle of the right edge",
  },
  {
    value: "top-left",
    label: "Top left",
    hint: "Can sit near Excalidraw’s menu",
  },
  {
    value: "top-right",
    label: "Top right",
    hint: "Can sit near Excalidraw’s extra tools",
  },
  {
    value: "top-center",
    label: "Top center",
    hint: "Overlaps Excalidraw’s top toolbar",
  },
];

const POS = new Set<string>(FULLSCREEN_EXIT_OPTIONS.map((o) => o.value));

export function parseFullscreenExit(raw: unknown): FullscreenExitPos {
  return typeof raw === "string" && POS.has(raw)
    ? (raw as FullscreenExitPos)
    : DEFAULT_FULLSCREEN_EXIT;
}

export function applyFullscreenExit(pos: FullscreenExitPos = DEFAULT_FULLSCREEN_EXIT): void {
  try {
    document.documentElement.dataset.fsExit = pos;
  } catch {
    /* ignore */
  }
}

export function readStoredFullscreenExit(): FullscreenExitPos {
  try {
    return parseFullscreenExit(localStorage.getItem("dms-fs-exit"));
  } catch {
    return DEFAULT_FULLSCREEN_EXIT;
  }
}
