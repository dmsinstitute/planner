import { useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import {
  parseExcalidrawScene,
  serializeExcalidrawScene,
} from "../lib/excalidrawScene";
import { getThemePreference, resolveTheme } from "../lib/theme";

function saveDebounceMs(): number {
  if (typeof document === "undefined") return 1400;
  // iPad / touch: fewer serialize+PATCH cycles while drawing.
  return document.documentElement.dataset.touch === "1" ? 2000 : 1400;
}

type PendingScene = {
  elements: readonly unknown[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
};

type Props = {
  noteId: string;
  /** Full persisted scene JSON — must be ready before this component mounts. */
  content: string;
  onSceneChange: (serialized: string) => void;
  readOnly?: boolean;
  /** Controlled fullscreen; omit for an internal toggle. */
  fullscreen?: boolean;
  onFullscreenChange?: (next: boolean) => void;
};

function notifyExcalidrawResize() {
  window.requestAnimationFrame(() => {
    window.dispatchEvent(new Event("resize"));
  });
}

function liveElementCount(elements: readonly unknown[]): number {
  return elements.filter((el) => !(el as { isDeleted?: boolean }).isDeleted)
    .length;
}

export default function ExcalidrawPad({
  noteId,
  content,
  onSceneChange,
  readOnly = false,
  fullscreen: fullscreenProp,
  onFullscreenChange,
}: Props) {
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    resolveTheme(getThemePreference()),
  );
  const [internalFs, setInternalFs] = useState(false);
  const fullscreen = fullscreenProp ?? internalFs;

  function setFullscreen(next: boolean) {
    if (fullscreenProp === undefined) setInternalFs(next);
    onFullscreenChange?.(next);
  }
  const saveTimer = useRef<number | null>(null);
  const latestSerialized = useRef(content);
  const pending = useRef<PendingScene | null>(null);
  const onSceneChangeRef = useRef(onSceneChange);
  const acceptSaves = useRef(false);
  onSceneChangeRef.current = onSceneChange;

  const initialData = useMemo(() => {
    const scene = parseExcalidrawScene(content);
    latestSerialized.current = serializeExcalidrawScene({
      elements: scene.elements,
      appState: scene.appState,
      files: scene.files,
    });
    return {
      elements: scene.elements as never[],
      appState: {
        ...scene.appState,
        collaborators: new Map(),
      },
      files: scene.files as never,
      scrollToContent: scene.elements.length > 0,
    };
    // Parent remounts with key={noteId} only after content is hydrated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  function flushPending() {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const scene = pending.current;
    if (!scene) return;
    pending.current = null;

    const nextCount = liveElementCount(scene.elements);
    const prevCount = liveElementCount(
      parseExcalidrawScene(latestSerialized.current).elements,
    );
    // Never wipe a stored drawing with an empty mount/onChange pulse.
    if (nextCount === 0 && prevCount > 0) return;

    const serialized = serializeExcalidrawScene(scene);
    if (serialized === latestSerialized.current) return;
    latestSerialized.current = serialized;
    onSceneChangeRef.current(serialized);
  }

  function scheduleSave(next: PendingScene) {
    if (!acceptSaves.current) return;
    pending.current = next;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      flushPending();
    }, saveDebounceMs());
  }

  useEffect(() => {
    const sync = () => setTheme(resolveTheme(getThemePreference()));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    latestSerialized.current = content;
    acceptSaves.current = false;
    // Excalidraw emits onChange while applying initialData — ignore that burst.
    const t = window.setTimeout(() => {
      acceptSaves.current = true;
    }, 600);
    return () => {
      window.clearTimeout(t);
      acceptSaves.current = false;
    };
  }, [noteId, content]);

  useEffect(() => {
    function onVis() {
      if (document.visibilityState === "hidden") flushPending();
    }
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      flushPending();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- flush uses refs
  }, [noteId]);

  useEffect(() => {
    notifyExcalidrawResize();
    if (!fullscreen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.dataset.excalidrawFs = "1";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setFullscreen(false);
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      delete document.documentElement.dataset.excalidrawFs;
      notifyExcalidrawResize();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  return (
    <div
      className={`excalidraw-pad${fullscreen ? " is-fullscreen" : ""}`}
    >
      <button
        type="button"
        className="excalidraw-fs-btn"
        aria-pressed={fullscreen}
        aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
        onClick={() => setFullscreen(!fullscreen)}
      >
        {fullscreen ? "Exit fullscreen" : "Fullscreen"}
      </button>
      <Excalidraw
        key={noteId}
        theme={theme}
        viewModeEnabled={readOnly}
        initialData={initialData}
        UIOptions={{
          canvasActions: {
            loadScene: false,
            export: { saveFileToDisk: true },
            toggleTheme: false,
          },
        }}
        onChange={(elements, appState, files) => {
          if (readOnly) return;
          // Defer JSON work until debounce fires — keeps strokes off the main-thread serialize path.
          scheduleSave({
            elements,
            appState: appState as unknown as Record<string, unknown>,
            files: (files ?? {}) as unknown as Record<string, unknown>,
          });
        }}
      />
    </div>
  );
}
