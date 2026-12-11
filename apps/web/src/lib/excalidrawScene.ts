/** Persisted Excalidraw scene stored in `notes.content` when format is excalidraw. */

export type ExcalidrawScene = {
  type: "excalidraw";
  version: 2;
  source: "dms-planner";
  elements: unknown[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
};

/**
 * Stored as white so Excalidraw's dark-theme invert yields a near-black canvas
 * matching the notes UI (`#111111`). Do not persist `#111111` here — invert
 * would turn it into a light canvas.
 */
export const BOARD_CANVAS_COLOR = "#ffffff";

/** Cream / empty defaults from Excalidraw — not treated as a deliberate choice. */
const DEFAULT_YELLOW_CANVAS = new Set([
  "",
  "transparent",
  "#fffce8",
  "#fdf8f6",
]);

export function normalizeBoardCanvasColor(color: unknown): string {
  const c = String(color ?? "")
    .trim()
    .toLowerCase();
  if (DEFAULT_YELLOW_CANVAS.has(c)) return BOARD_CANVAS_COLOR;
  return String(color ?? BOARD_CANVAS_COLOR).trim() || BOARD_CANVAS_COLOR;
}

export const EMPTY_EXCALIDRAW_SCENE: ExcalidrawScene = {
  type: "excalidraw",
  version: 2,
  source: "dms-planner",
  elements: [],
  appState: {
    viewBackgroundColor: BOARD_CANVAS_COLOR,
  },
  files: {},
};

export function parseExcalidrawScene(raw: string): ExcalidrawScene {
  if (!raw.trim()) return structuredClone(EMPTY_EXCALIDRAW_SCENE);
  try {
    const parsed = JSON.parse(raw) as Partial<ExcalidrawScene>;
    const appState =
      parsed.appState && typeof parsed.appState === "object"
        ? { ...(parsed.appState as Record<string, unknown>) }
        : {};
    appState.viewBackgroundColor = normalizeBoardCanvasColor(
      appState.viewBackgroundColor,
    );
    return {
      type: "excalidraw",
      version: 2,
      source: "dms-planner",
      elements: Array.isArray(parsed.elements) ? parsed.elements : [],
      appState,
      files:
        parsed.files && typeof parsed.files === "object"
          ? (parsed.files as Record<string, unknown>)
          : {},
    };
  } catch {
    return structuredClone(EMPTY_EXCALIDRAW_SCENE);
  }
}

export function serializeExcalidrawScene(input: {
  elements: readonly unknown[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
}): string {
  // Keep a lean appState — Excalidraw's full state is huge and mostly UI chrome.
  const appState: Record<string, unknown> = {
    viewBackgroundColor: normalizeBoardCanvasColor(
      input.appState.viewBackgroundColor,
    ),
    currentItemFontFamily: input.appState.currentItemFontFamily,
    gridSize: input.appState.gridSize ?? null,
    theme: input.appState.theme,
  };
  const scene: ExcalidrawScene = {
    type: "excalidraw",
    version: 2,
    source: "dms-planner",
    elements: input.elements.filter(
      (el) => !(el as { isDeleted?: boolean }).isDeleted,
    ) as unknown[],
    appState,
    files: input.files ?? {},
  };
  return JSON.stringify(scene);
}
