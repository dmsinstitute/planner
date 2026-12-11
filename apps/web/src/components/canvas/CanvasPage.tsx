/**
 * Canvas page — a OneNote-style freeform notebook page.
 *
 * Click anywhere to type; containers (text, images, files, recordings, math,
 * Excalidraw drawings) are positioned freely; ink sits on its own layer.
 * Ribbon: Home · Insert · Draw · View · Review · History.
 */
import {
  type CSSProperties,
  type ClipboardEvent as RClipboardEvent,
  type DragEvent as RDragEvent,
  type KeyboardEvent as RKeyboardEvent,
  type PointerEvent as RPointerEvent,
  type ReactNode,
  lazy,
  memo,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import katex from "katex";
import "katex/dist/katex.min.css";
import {
  CANVAS_RULES,
  type CanvasContainer,
  type CanvasDoc,
  type CanvasRule,
  type CanvasStroke,
  type CanvasStrokeTool,
  type Note,
  canvasPlainText,
  emptyCanvasDoc,
  htmlToPlainText,
  isLockedCanvas,
  parseCanvasDoc,
} from "@dms/shared";
import { api } from "../../api/client";
import { speakText, stopSpeaking } from "../../lib/tts";
import { EMPTY_EXCALIDRAW_SCENE } from "../../lib/excalidrawScene";
import {
  CANVAS_TEMPLATES,
  FONTS,
  FONT_SIZES,
  HIGHLIGHTS,
  INK_COLORS,
  NOTE_TAGS,
  PAPER_COLORS,
  STYLE_OPTIONS,
  SYMBOLS,
  TAG_BY_ID,
  TEXT_COLORS,
  cid,
} from "./catalog";
import {
  type Rect,
  normRect,
  rectsIntersect,
  strokeBounds,
  strokeHit,
  strokeSvgProps,
} from "./ink";
import {
  type CanvasLockKey,
  decryptCanvas,
  deriveLockKey,
  encryptCanvas,
  parseLocked,
} from "./lock";
import { type CanvasVersion, listVersions, snapshotVersion } from "./history";
import {
  MAX_ATTACHMENT_BYTES,
  downloadDataUrl,
  formatBytes,
  imageFileToDataUrl,
  pickFiles,
  readAsDataUrl,
} from "./media";
import {
  type FormatSnapshot,
  type TableOp,
  applyFontFamily,
  applyFontSize,
  applyFormat,
  captureFormat,
  currentBlock,
  currentCell,
  exec,
  getSavedRange,
  insertHtml,
  insertText,
  moveCell,
  normalizeUrl,
  restoreSelection,
  tableHtml,
  tableOp,
  textRootOf,
  toggleTag,
  trackSelection,
} from "./richtext";
import { escapeHtml, sanitizeHtml, textToHtml } from "./sanitize";
import "./canvas.css";

const ExcalidrawPad = lazy(() => import("../ExcalidrawPad"));

const HEADER_H = 110;
const SAVE_MS = 900;
const UNDO_CAP = 80;

type Tool = "type" | "select" | "eraser" | CanvasStrokeTool;
type Tab = "home" | "insert" | "draw" | "view" | "review" | "history";
type Dialog =
  | null
  | "tags"
  | "versions"
  | "lock"
  | "link-page"
  | "templates";

/** Imperative hooks for hosts (Learn uses it to drop PDF clips onto the page). */
export type CanvasPageApi = {
  insertImage: (src: string, width: number, height: number, alt?: string) => void;
  insertText: (html: string) => void;
};

type Props = {
  note: Note;
  apiRef?: { current: CanvasPageApi | null };
  /** Hide the full-page toggle (host manages layout). */
  hideFullscreen?: boolean;
  title: string;
  onTitleChange: (title: string) => void;
  /** Persist serialized page content (plaintext JSON or locked envelope). */
  onContentChange: (serialized: string) => void;
  fullscreen: boolean;
  onFullscreenChange: (next: boolean) => void;
};

type Recording = {
  kind: "audio" | "video";
  recorder: MediaRecorder;
  stream: MediaStream;
  startedAt: number;
};

type Selection = { strokes: Set<string>; boxes: Set<string> };

const emptySelection = (): Selection => ({ strokes: new Set(), boxes: new Set() });

function fmtDate(iso: string) {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString(undefined, {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    }),
    time: d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
  };
}

function ruleBackground(rule: CanvasRule, color: string): CSSProperties {
  const line = color || "rgba(80, 140, 200, 0.35)";
  const ruled = (gap: number): CSSProperties => ({
    backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${gap - 1}px, ${line} ${gap - 1}px, ${line} ${gap}px)`,
    backgroundPosition: `0 ${HEADER_H}px`,
  });
  const grid = (gap: number): CSSProperties => ({
    backgroundImage: `linear-gradient(to right, ${line} 1px, transparent 1px), linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
    backgroundSize: `${gap}px ${gap}px`,
    backgroundPosition: `0 ${HEADER_H}px`,
  });
  switch (rule) {
    case "narrow":
      return ruled(22);
    case "college":
      return ruled(28);
    case "wide":
      return ruled(36);
    case "grid-small":
      return grid(16);
    case "grid-medium":
      return grid(26);
    case "grid-large":
      return grid(42);
    default:
      return {};
  }
}

function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return (
    t.isContentEditable ||
    t.tagName === "INPUT" ||
    t.tagName === "TEXTAREA" ||
    t.tagName === "SELECT"
  );
}

function isEmptyText(html: string | undefined): boolean {
  if (!html) return true;
  if (/<(img|table|hr|input)\b/i.test(html)) return false;
  if (/data-tag=/.test(html)) return false;
  return htmlToPlainText(html).trim() === "";
}

/* ------------------------------------------------------------------ */
/* Rich text container                                                 */
/* ------------------------------------------------------------------ */

const RichText = memo(function RichText({
  id,
  html,
  spellcheck,
  onInput,
  onFocus,
  onKeyDown,
  onOpenLink,
}: {
  id: string;
  html: string;
  spellcheck: boolean;
  onInput: (id: string, html: string) => void;
  onFocus: (id: string) => void;
  onKeyDown: (e: RKeyboardEvent<HTMLDivElement>, id: string) => void;
  onOpenLink: (href: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.innerHTML = sanitizeHtml(html);
    // Mount-only: the DOM owns the text after this; remount (key) to reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={ref}
      className="cv-text"
      data-box={id}
      contentEditable
      suppressContentEditableWarning
      spellCheck={spellcheck}
      onInput={() => ref.current && onInput(id, ref.current.innerHTML)}
      onFocus={() => onFocus(id)}
      onKeyDown={(e) => onKeyDown(e, id)}
      onKeyUp={trackSelection}
      onMouseUp={trackSelection}
      onMouseDown={(e) => {
        // Checkbox hit on a To Do tag (the ::before glyph lives in the left gutter).
        const target = e.target as HTMLElement;
        const block = target.closest?.("[data-tag]") as HTMLElement | null;
        if (block && ref.current?.contains(block) && block.dataset.tag === "todo") {
          const rect = block.getBoundingClientRect();
          const scale = rect.width / (block.offsetWidth || rect.width) || 1;
          if (e.clientX - rect.left < 22 * scale) {
            e.preventDefault();
            block.dataset.checked = block.dataset.checked === "1" ? "0" : "1";
            onInput(id, ref.current.innerHTML);
          }
        }
      }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest?.("a");
        if (a && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          const href = a.getAttribute("href");
          if (href) onOpenLink(href);
        }
      }}
    />
  );
});

function MathView({ tex }: { tex: string }) {
  const html = useMemo(
    () =>
      katex.renderToString(tex || "\\text{Double-click to edit equation}", {
        throwOnError: false,
        displayMode: true,
        output: "html",
        trust: false,
      }),
    [tex],
  );
  return <div className="cv-math" dangerouslySetInnerHTML={{ __html: html }} />;
}

/* ------------------------------------------------------------------ */
/* Ribbon primitives                                                   */
/* ------------------------------------------------------------------ */

function RB({
  label,
  title,
  onClick,
  active,
  disabled,
  wide,
  children,
}: {
  label?: string;
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  wide?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`cv-rb${active ? " active" : ""}${wide ? " wide" : ""}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children ?? label}
    </button>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="cv-group" role="group" aria-label={label}>
      <div className="cv-group-body">{children}</div>
      <div className="cv-group-label">{label}</div>
    </div>
  );
}

function Swatches({
  colors,
  onPick,
  current,
  title,
}: {
  colors: string[];
  onPick: (c: string) => void;
  current?: string;
  title: string;
}) {
  return (
    <div className="cv-swatches" role="group" aria-label={title}>
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          className={`cv-swatch${current === c ? " active" : ""}${c === "transparent" ? " none" : ""}`}
          style={{ background: c === "transparent" ? undefined : c }}
          title={c === "transparent" ? "No color" : c}
          aria-label={c === "transparent" ? "No color" : c}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(c)}
        />
      ))}
    </div>
  );
}

function Drop({
  label,
  title,
  children,
  wide,
}: {
  label: ReactNode;
  title: string;
  children: (close: () => void) => ReactNode;
  wide?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  return (
    <div className="cv-drop" ref={ref}>
      <button
        type="button"
        className={`cv-rb${open ? " active" : ""}${wide ? " wide" : ""}`}
        title={title}
        aria-label={title}
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        {label} <span className="cv-caret">▾</span>
      </button>
      {open && (
        <div className="cv-drop-menu" onMouseDown={(e) => e.preventDefault()}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function CanvasPage({
  note,
  apiRef,
  hideFullscreen = false,
  title,
  onTitleChange,
  onContentChange,
  fullscreen,
  onFullscreenChange,
}: Props) {
  const navigate = useNavigate();

  // ---- document state ------------------------------------------------
  const initiallyLocked = isLockedCanvas(note.content);
  const docRef = useRef<CanvasDoc>(
    initiallyLocked ? emptyCanvasDoc() : parseCanvasDoc(note.content),
  );
  const [lockedEnv, setLockedEnv] = useState(() =>
    initiallyLocked ? parseLocked(note.content) : null,
  );
  const lockKeyRef = useRef<CanvasLockKey | null>(null);
  const [isProtected, setIsProtected] = useState(initiallyLocked);
  const [, setRev] = useState(0);
  const [mountKey, setMountKey] = useState(0);
  const rerender = () => setRev((r) => r + 1);

  const undoRef = useRef<string[]>([]);
  const redoRef = useRef<string[]>([]);
  const lastPlainRef = useRef(initiallyLocked ? "" : JSON.stringify(docRef.current));
  const saveTimer = useRef<number | null>(null);
  const onContentChangeRef = useRef(onContentChange);
  onContentChangeRef.current = onContentChange;

  // ---- UI state ------------------------------------------------------
  const [tab, setTab] = useState<Tab>("home");
  const [tool, setTool] = useState<Tool>("type");
  const [inkColor, setInkColor] = useState("#000000");
  const [inkWidth, setInkWidth] = useState(2.5);
  const [zoom, setZoom] = useState(1);
  const [spell, setSpell] = useState(true);
  const [selected, setSelected] = useState<Selection>(emptySelection);
  const [editingBox, setEditingBox] = useState<string | null>(null);
  const [mathEditing, setMathEditing] = useState<string | null>(null);
  const [drawingEditing, setDrawingEditing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQ, setFindQ] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [findCount, setFindCount] = useState(0);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [recTick, setRecTick] = useState(0);
  const [painter, setPainter] = useState<FormatSnapshot | null>(null);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<CanvasStroke | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState({ w: 900, h: 700 });
  const [savedTick, setSavedTick] = useState(0);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const focusNextRef = useRef<string | null>(null);
  const penSeenRef = useRef(false);
  const gestureRef = useRef<
    | null
    | { kind: "ink"; stroke: CanvasStroke }
    | { kind: "erase" }
    | { kind: "marquee"; x0: number; y0: number }
    | { kind: "move-sel"; x0: number; y0: number; moved: boolean }
  >(null);

  const doc = docRef.current;

  function flash(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2600);
  }

  // ---- persistence ---------------------------------------------------
  async function flush() {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (lockedEnv) return; // nothing decrypted → nothing to save
    const plain = JSON.stringify(docRef.current);
    if (plain === lastPlainRef.current) return;
    lastPlainRef.current = plain;
    setSavedTick((t) => t + 1);
    if (lockKeyRef.current) {
      onContentChangeRef.current(await encryptCanvas(docRef.current, lockKeyRef.current));
    } else {
      onContentChangeRef.current(plain);
      void snapshotVersion(note.id, plain);
    }
  }
  const flushRef = useRef(flush);
  flushRef.current = flush;

  function scheduleSave() {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void flushRef.current(), SAVE_MS);
  }

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") void flushRef.current();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      pruneEmpty(null, false);
      void flushRef.current();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pushUndo() {
    undoRef.current.push(JSON.stringify(docRef.current));
    if (undoRef.current.length > UNDO_CAP) undoRef.current.shift();
    redoRef.current = [];
  }

  function commit(fn: (d: CanvasDoc) => void, undoable = true) {
    if (undoable) pushUndo();
    fn(docRef.current);
    rerender();
    scheduleSave();
  }

  function replaceDoc(next: CanvasDoc) {
    docRef.current = next;
    setSelected(emptySelection());
    setMountKey((k) => k + 1);
    scheduleSave();
  }

  function undo() {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push(JSON.stringify(docRef.current));
    replaceDoc(JSON.parse(prev) as CanvasDoc);
  }

  function redo() {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(JSON.stringify(docRef.current));
    replaceDoc(JSON.parse(next) as CanvasDoc);
  }

  // ---- geometry ------------------------------------------------------
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setViewport({ w: el.clientWidth, h: el.clientHeight }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [lockedEnv]);

  function boxHeight(c: CanvasContainer): number {
    const el = bodyRef.current?.querySelector<HTMLElement>(`[data-wrap="${c.id}"]`);
    return el?.offsetHeight ?? c.h ?? 120;
  }

  let maxX = 0;
  let maxY = 0;
  for (const c of doc.containers) {
    maxX = Math.max(maxX, c.x + c.w);
    maxY = Math.max(maxY, c.y + (c.h ?? 240));
  }
  for (const s of doc.ink) {
    const b = strokeBounds(s);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  const pageW = Math.max(viewport.w / zoom - 2, maxX + 320, doc.pageWidth ?? 0);
  const pageH = Math.max(viewport.h / zoom - 2, maxY + HEADER_H + 520);
  const bodyH = pageH - HEADER_H;

  function toBody(clientX: number, clientY: number) {
    const r = bodyRef.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: (clientX - r.left) / zoom, y: (clientY - r.top) / zoom };
  }

  /** Where the next inserted object goes: last click, else below everything. */
  function insertPoint(w = 420): { x: number; y: number } {
    pruneEmpty(null, false); // an empty box you clicked into shouldn't push the insert down
    if (lastPointRef.current) {
      // Start at the last click, then slide down past anything it would overlap.
      const p = { ...lastPointRef.current };
      for (let guard = 0; guard < 200; guard++) {
        const hit = docRef.current.containers.find((c) =>
          rectsIntersect(
            { x: p.x, y: p.y, w, h: 40 },
            { x: c.x, y: c.y, w: c.w, h: boxHeight(c) },
          ),
        );
        if (!hit) break;
        p.y = hit.y + boxHeight(hit) + 20;
      }
      lastPointRef.current = { x: p.x, y: p.y + 60 };
      return p;
    }
    let bottom = 16;
    for (const c of docRef.current.containers) bottom = Math.max(bottom, c.y + boxHeight(c));
    const scrollTop = (scrollerRef.current?.scrollTop ?? 0) / zoom - HEADER_H;
    return { x: 48, y: Math.max(bottom + 24, scrollTop + 40) };
  }

  // ---- containers ----------------------------------------------------
  function addContainer(c: Omit<CanvasContainer, "id"> & { id?: string }, focus = false) {
    const id = c.id ?? cid();
    // Inserting something always drops back to typing so the new item is reachable.
    setTool("type");
    const maxZ = docRef.current.containers.reduce((m, x) => Math.max(m, x.z ?? 0), 0);
    commit((d) => d.containers.push({ ...c, id, z: maxZ + 1 }));
    if (focus) focusNextRef.current = id;
    setSelected({ strokes: new Set(), boxes: new Set([id]) });
    return id;
  }

  function updateContainer(id: string, patch: Partial<CanvasContainer>, undoable = true) {
    commit((d) => {
      const c = d.containers.find((x) => x.id === id);
      if (c) Object.assign(c, patch);
    }, undoable);
  }

  function removeContainers(ids: Set<string>) {
    if (!ids.size) return;
    commit((d) => {
      d.containers = d.containers.filter((c) => !ids.has(c.id));
    });
    setSelected(emptySelection());
  }

  /** OneNote drops text boxes you clicked into but never typed in. */
  function pruneEmpty(keep: string | null, render = true) {
    const before = docRef.current.containers.length;
    docRef.current.containers = docRef.current.containers.filter(
      (c) => c.kind !== "text" || c.id === keep || !isEmptyText(c.html),
    );
    if (docRef.current.containers.length !== before) {
      if (render) rerender();
      scheduleSave();
    }
  }

  useEffect(() => {
    const id = focusNextRef.current;
    if (!id) return;
    focusNextRef.current = null;
    const el = bodyRef.current?.querySelector<HTMLElement>(`.cv-text[data-box="${id}"]`);
    if (el) {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      trackSelection();
    }
  });

  function onTextInput(id: string, html: string) {
    const c = docRef.current.containers.find((x) => x.id === id);
    if (!c) return;
    c.html = html;
    scheduleSave();
  }

  function onTextFocus(id: string) {
    pushUndo(); // checkpoint before typing — native undo covers keystrokes
    setEditingBox(id);
    setSelected({ strokes: new Set(), boxes: new Set([id]) });
  }

  function syncFromDom(root: HTMLElement | null) {
    if (!root) return;
    const id = root.dataset.box;
    if (id) onTextInput(id, root.innerHTML);
  }

  /** Run a rich-text command on the focused box (or tell the user to click into text). */
  function rt(fn: () => HTMLElement | null) {
    const root = fn();
    if (!root) {
      flash("Click into some text first");
      return;
    }
    syncFromDom(root);
  }

  function ensureTextTarget(): boolean {
    return Boolean(getSavedRange() && restoreSelection());
  }

  /** Insert HTML at the caret, or in a new text box when no text is focused. */
  function insertRich(html: string) {
    if (ensureTextTarget()) {
      syncFromDom(insertHtml(html));
      return;
    }
    const p = insertPoint();
    addContainer({ kind: "text", x: p.x, y: p.y, w: 480, html }, true);
  }

  function insertPlain(text: string) {
    if (ensureTextTarget()) {
      syncFromDom(insertText(text));
      return;
    }
    insertRich(escapeHtml(text));
  }

  // ---- keyboard ------------------------------------------------------
  function onTextKeyDown(e: RKeyboardEvent<HTMLDivElement>, id: string) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && /^[1-9]$/.test(e.key) && !e.shiftKey && !e.altKey) {
      const tag = NOTE_TAGS.find((t) => t.key === e.key);
      if (tag) {
        e.preventDefault();
        trackSelection();
        rt(() => toggleTag(tag.id));
      }
      return;
    }
    if (mod && e.key === "0") {
      e.preventDefault();
      trackSelection();
      const hit = currentBlock();
      if (hit) {
        delete hit.block.dataset.tag;
        delete hit.block.dataset.checked;
        syncFromDom(hit.root);
      }
      return;
    }
    if (mod && e.key === ".") {
      e.preventDefault();
      trackSelection();
      rt(() => exec("insertUnorderedList"));
      return;
    }
    if (mod && e.key === "/") {
      e.preventDefault();
      trackSelection();
      rt(() => exec("insertOrderedList"));
      return;
    }
    if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      trackSelection();
      insertLink();
      return;
    }
    if (e.altKey && e.shiftKey && ["d", "t", "f"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      trackSelection();
      const now = new Date();
      const k = e.key.toLowerCase();
      insertPlain(
        k === "d"
          ? now.toLocaleDateString()
          : k === "t"
            ? now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
            : now.toLocaleString(),
      );
      return;
    }
    if (e.key === "Tab") {
      trackSelection();
      const hit = currentCell();
      if (hit) {
        e.preventDefault();
        moveCell(hit.cell, e.shiftKey);
        syncFromDom(hit.root);
        return;
      }
      e.preventDefault();
      rt(() => exec(e.shiftKey ? "outdent" : "indent"));
      return;
    }
    if (e.key === "Escape") {
      (e.currentTarget as HTMLElement).blur();
      setEditingBox(null);
      void id;
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const root = scrollerRef.current?.closest(".cv-root");
      if (!root) return;
      const inside =
        root.contains(document.activeElement) ||
        document.activeElement === document.body;
      if (!inside) return;
      if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && (selected.boxes.size || selected.strokes.size)) {
        e.preventDefault();
        deleteSelection();
      } else if (e.key === "Escape") {
        setSelected(emptySelection());
        setTool("type");
      } else if (mod && e.key.toLowerCase() === "a" && tool === "select") {
        e.preventDefault();
        setSelected({
          strokes: new Set(docRef.current.ink.map((s) => s.id)),
          boxes: new Set(docRef.current.containers.map((c) => c.id)),
        });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const onSel = () => trackSelection();
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, []);

  // Format painter: apply on the next selection made inside a text box.
  useEffect(() => {
    if (!painter) return;
    const onUp = () => {
      window.setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed) return;
        if (!textRootOf(sel.anchorNode)) return;
        trackSelection();
        rt(() => applyFormat(painter));
        setPainter(null);
      }, 0);
    };
    document.addEventListener("mouseup", onUp);
    return () => document.removeEventListener("mouseup", onUp);
  });

  function deleteSelection() {
    const { strokes, boxes } = selected;
    commit((d) => {
      d.ink = d.ink.filter((s) => !strokes.has(s.id));
      d.containers = d.containers.filter((c) => !boxes.has(c.id));
    });
    setSelected(emptySelection());
  }

  // ---- page pointer: type / ink / erase / select ---------------------
  function onBodyPointerDown(e: RPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const p = toBody(e.clientX, e.clientY);
    if (e.pointerType === "pen") penSeenRef.current = true;

    if (tool === "type") {
      const onBackground =
        e.target === e.currentTarget ||
        (e.target as HTMLElement).classList?.contains("cv-ink");
      if (!onBackground) return;
      lastPointRef.current = p;
      pruneEmpty(null);
      setSelected(emptySelection());
      e.preventDefault();
      addContainer(
        { kind: "text", x: Math.max(0, p.x - 4), y: Math.max(0, p.y - 12), w: 420, html: "" },
        true,
      );
      return;
    }

    // Palm rejection: once a stylus has been seen, fingers scroll instead of inking.
    if (e.pointerType === "touch" && penSeenRef.current) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);

    if (tool === "eraser") {
      pushUndo();
      gestureRef.current = { kind: "erase" };
      eraseAt(p.x, p.y);
      return;
    }
    if (tool === "select") {
      const b = selectionBounds();
      if (b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
        pushUndo();
        gestureRef.current = { kind: "move-sel", x0: p.x, y0: p.y, moved: false };
        return;
      }
      gestureRef.current = { kind: "marquee", x0: p.x, y0: p.y };
      setMarquee({ x: p.x, y: p.y, w: 0, h: 0 });
      setSelected(emptySelection());
      return;
    }
    const pressure = e.pressure > 0 && e.pointerType === "pen" ? e.pressure : 0.5;
    const stroke: CanvasStroke = {
      id: cid("ink"),
      tool,
      color: tool === "highlighter" && inkColor === "#000000" ? "#ffff00" : inkColor,
      width: tool === "highlighter" ? Math.max(10, inkWidth * 5) : inkWidth,
      points: [[p.x, p.y, pressure]],
    };
    gestureRef.current = { kind: "ink", stroke };
    setDraft(stroke);
  }

  function onBodyPointerMove(e: RPointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (!g) return;
    const p = toBody(e.clientX, e.clientY);
    if (g.kind === "ink") {
      const s = g.stroke;
      if (s.tool === "pen" || s.tool === "highlighter") {
        const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
        for (const ev of events) {
          const q = toBody(ev.clientX, ev.clientY);
          const last = s.points[s.points.length - 1]!;
          if (Math.hypot(q.x - last[0], q.y - last[1]) < 0.8) continue;
          s.points.push([q.x, q.y, ev.pressure || 0.5]);
        }
      } else {
        s.points = [s.points[0]!, [p.x, p.y, 0.5]];
      }
      setDraft({ ...s, points: [...s.points] });
    } else if (g.kind === "erase") {
      eraseAt(p.x, p.y);
    } else if (g.kind === "marquee") {
      setMarquee(normRect(g.x0, g.y0, p.x, p.y));
    } else if (g.kind === "move-sel") {
      const dx = p.x - g.x0;
      const dy = p.y - g.y0;
      if (!dx && !dy) return;
      g.x0 = p.x;
      g.y0 = p.y;
      g.moved = true;
      const d = docRef.current;
      for (const s of d.ink)
        if (selected.strokes.has(s.id))
          s.points = s.points.map(([x, y, pr]) => [x + dx, y + dy, pr]);
      for (const c of d.containers)
        if (selected.boxes.has(c.id)) {
          c.x += dx;
          c.y += dy;
        }
      rerender();
    }
  }

  function onBodyPointerUp() {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (!g) return;
    if (g.kind === "ink") {
      const s = g.stroke;
      setDraft(null);
      const isShape = s.tool !== "pen" && s.tool !== "highlighter";
      if (isShape && s.points.length < 2) return;
      commit((d) => d.ink.push(s));
    } else if (g.kind === "erase") {
      scheduleSave();
    } else if (g.kind === "marquee") {
      const m = marquee;
      setMarquee(null);
      if (!m || (m.w < 3 && m.h < 3)) return;
      const strokes = new Set(
        docRef.current.ink.filter((s) => rectsIntersect(m, strokeBounds(s))).map((s) => s.id),
      );
      const boxes = new Set(
        docRef.current.containers
          .filter((c) => rectsIntersect(m, { x: c.x, y: c.y, w: c.w, h: boxHeight(c) }))
          .map((c) => c.id),
      );
      setSelected({ strokes, boxes });
    } else if (g.kind === "move-sel") {
      if (g.moved) scheduleSave();
      else undoRef.current.pop();
    }
  }

  function eraseAt(x: number, y: number) {
    const r = 6 / zoom + inkWidth;
    const before = docRef.current.ink.length;
    docRef.current.ink = docRef.current.ink.filter((s) => !strokeHit(s, x, y, r));
    if (docRef.current.ink.length !== before) rerender();
  }

  function selectionBounds(): Rect | null {
    const rects: Rect[] = [];
    for (const s of doc.ink) if (selected.strokes.has(s.id)) rects.push(strokeBounds(s));
    for (const c of doc.containers)
      if (selected.boxes.has(c.id)) rects.push({ x: c.x, y: c.y, w: c.w, h: boxHeight(c) });
    if (!rects.length) return null;
    const x = Math.min(...rects.map((r) => r.x));
    const y = Math.min(...rects.map((r) => r.y));
    const x2 = Math.max(...rects.map((r) => r.x + r.w));
    const y2 = Math.max(...rects.map((r) => r.y + r.h));
    return { x, y, w: x2 - x, h: y2 - y };
  }

  // ---- container drag / resize --------------------------------------
  function startDrag(e: RPointerEvent, c: CanvasContainer) {
    e.preventDefault();
    e.stopPropagation();
    pushUndo();
    const start = toBody(e.clientX, e.clientY);
    const ox = c.x;
    const oy = c.y;
    setSelected({ strokes: new Set(), boxes: new Set([c.id]) });
    let moved = false;
    const move = (ev: PointerEvent) => {
      const p = toBody(ev.clientX, ev.clientY);
      const live = docRef.current.containers.find((x) => x.id === c.id);
      if (!live) return;
      live.x = Math.max(0, Math.round(ox + p.x - start.x));
      live.y = Math.max(0, Math.round(oy + p.y - start.y));
      moved = true;
      rerender();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) scheduleSave();
      else undoRef.current.pop();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function startResize(e: RPointerEvent, c: CanvasContainer, corner: boolean) {
    e.preventDefault();
    e.stopPropagation();
    pushUndo();
    const start = toBody(e.clientX, e.clientY);
    const ow = c.w;
    const oh = c.h ?? boxHeight(c);
    const aspect = c.kind === "image" && c.h ? c.h / c.w : null;
    const move = (ev: PointerEvent) => {
      const p = toBody(ev.clientX, ev.clientY);
      const live = docRef.current.containers.find((x) => x.id === c.id);
      if (!live) return;
      live.w = Math.max(80, Math.round(ow + p.x - start.x));
      if (corner) {
        live.h = aspect
          ? Math.round(live.w * aspect)
          : Math.max(60, Math.round(oh + p.y - start.y));
      }
      rerender();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      scheduleSave();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function reorder(c: CanvasContainer, front: boolean) {
    const zs = docRef.current.containers.map((x) => x.z ?? 0);
    updateContainer(c.id, { z: front ? Math.max(...zs) + 1 : Math.min(...zs) - 1 });
  }

  function duplicate(c: CanvasContainer) {
    const copy = JSON.parse(JSON.stringify(c)) as CanvasContainer;
    addContainer({ ...copy, id: undefined, x: c.x + 24, y: c.y + 24 });
    setMountKey((k) => k + 1);
  }

  // ---- inserts -------------------------------------------------------
  async function insertFiles(files: File[], at?: { x: number; y: number }) {
    let offset = 0;
    for (const file of files) {
      const p = at ? { x: at.x + offset, y: at.y + offset } : insertPoint();
      offset += 24;
      try {
        if (file.type.startsWith("image/")) {
          const img = await imageFileToDataUrl(file);
          const w = Math.min(560, img.width);
          addContainer({
            kind: "image",
            x: p.x,
            y: p.y,
            w,
            h: Math.round((w * img.height) / img.width),
            src: img.src,
            alt: file.name,
            name: file.name,
          });
        } else {
          if (file.size > MAX_ATTACHMENT_BYTES) {
            flash(`${file.name} is larger than ${formatBytes(MAX_ATTACHMENT_BYTES)}`);
            continue;
          }
          const kind = file.type.startsWith("audio/")
            ? "audio"
            : file.type.startsWith("video/")
              ? "video"
              : "file";
          addContainer({
            kind,
            x: p.x,
            y: p.y,
            w: kind === "video" ? 480 : 320,
            src: await readAsDataUrl(file),
            name: file.name,
            mime: file.type,
            size: file.size,
          });
        }
      } catch (err) {
        flash(err instanceof Error ? err.message : "Could not insert file");
      }
    }
  }

  function insertTable(rows: number, cols: number) {
    insertRich(tableHtml(rows, cols));
  }

  function insertLink() {
    const r = getSavedRange();
    const raw = prompt("Link address (https://…)");
    if (!raw) return;
    const url = normalizeUrl(raw);
    if (!url) {
      flash("That doesn't look like a web address");
      return;
    }
    if (r && !r.collapsed) rt(() => exec("createLink", url));
    else insertRich(`<a href="${escapeHtml(url)}">${escapeHtml(raw)}</a>&nbsp;`);
  }

  function insertDateTime(kind: "date" | "time" | "both") {
    const now = new Date();
    insertPlain(
      kind === "date"
        ? now.toLocaleDateString()
        : kind === "time"
          ? now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
          : now.toLocaleString(),
    );
  }

  function insertMath() {
    const p = insertPoint();
    const id = addContainer({ kind: "math", x: p.x, y: p.y, w: 420, tex: "" });
    setMathEditing(id);
  }

  function insertDrawing() {
    const p = insertPoint(640);
    const id = addContainer({
      kind: "excalidraw",
      x: p.x,
      y: p.y,
      w: 640,
      h: 420,
      scene: JSON.stringify(EMPTY_EXCALIDRAW_SCENE),
    });
    setDrawingEditing(id);
  }

  async function startRecording(kind: "audio" | "video") {
    if (recording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      flash("Recording isn't supported in this browser");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === "audio" ? { audio: true } : { audio: true, video: { width: 1280 } },
      );
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const at = insertPoint();
      recorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || (kind === "audio" ? "audio/webm" : "video/webm") });
        if (blob.size > MAX_ATTACHMENT_BYTES * 2) {
          flash("Recording too large to store on the page");
          return;
        }
        const stamp = new Date().toLocaleString();
        addContainer({
          kind,
          x: at.x,
          y: at.y,
          w: kind === "video" ? 480 : 340,
          src: await readAsDataUrl(blob),
          name: `${kind === "audio" ? "Audio" : "Video"} recording ${stamp}`,
          mime: blob.type,
          size: blob.size,
        });
      };
      recorder.start(1000);
      setRecording({ kind, recorder, stream, startedAt: Date.now() });
    } catch {
      flash("Microphone/camera permission was denied");
    }
  }

  function stopRecording() {
    if (!recording) return;
    recording.recorder.stop();
    setRecording(null);
  }

  useEffect(() => {
    if (!recording) return;
    if (recording.kind === "video" && previewVideoRef.current) {
      previewVideoRef.current.srcObject = recording.stream;
    }
    const t = window.setInterval(() => setRecTick((x) => x + 1), 500);
    return () => window.clearInterval(t);
  }, [recording]);

  async function createTaskFromLine() {
    const hit = currentBlock();
    const sel = window.getSelection()?.toString().trim();
    const text = (sel || hit?.block.innerText || "").trim().split("\n")[0]?.slice(0, 240);
    if (!text) {
      flash("Put the cursor on a line of text first");
      return;
    }
    try {
      const task = await api.tasks.create({ title: text });
      if (hit) {
        hit.block.dataset.tag = "todo";
        hit.block.dataset.checked = hit.block.dataset.checked ?? "0";
        hit.block.dataset.taskId = task.id;
        syncFromDom(hit.root);
      }
      flash(`Task created: ${text}`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not create task");
    }
  }

  // ---- paste / drop --------------------------------------------------
  async function onPaste(e: RClipboardEvent) {
    const files = Array.from(e.clipboardData.files ?? []);
    const inText = textRootOf(e.target as Node);
    if (files.length) {
      e.preventDefault();
      const images = files.filter((f) => f.type.startsWith("image/"));
      if (inText && images.length === files.length) {
        trackSelection();
        for (const f of images) {
          const img = await imageFileToDataUrl(f);
          const w = Math.min(480, img.width);
          syncFromDom(insertHtml(`<img src="${img.src}" width="${w}" alt="">`));
        }
        return;
      }
      await insertFiles(files);
      return;
    }
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    if (inText) {
      if (html) {
        e.preventDefault();
        trackSelection();
        syncFromDom(insertHtml(sanitizeHtml(html)));
      }
      return; // plain text: let the browser insert it natively
    }
    if (isEditableTarget(e.target)) return;
    if (html || text) {
      e.preventDefault();
      const p = insertPoint();
      addContainer({
        kind: "text",
        x: p.x,
        y: p.y,
        w: 480,
        html: html ? sanitizeHtml(html) : textToHtml(text),
      });
      setMountKey((k) => k + 1);
    }
  }

  function onDrop(e: RDragEvent) {
    const files = Array.from(e.dataTransfer.files ?? []);
    if (!files.length) return;
    e.preventDefault();
    void insertFiles(files, toBody(e.clientX, e.clientY));
  }

  // ---- find on page --------------------------------------------------
  const findRangesRef = useRef<Range[]>([]);
  useEffect(() => {
    const H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    registry?.delete("cv-find");
    registry?.delete("cv-find-current");
    findRangesRef.current = [];
    if (!findOpen || !findQ.trim()) {
      setFindCount(0);
      return;
    }
    const needle = findQ.toLowerCase();
    const ranges: Range[] = [];
    const roots = bodyRef.current?.querySelectorAll(".cv-text") ?? [];
    for (const root of Array.from(roots)) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n: Node | null;
      while ((n = walker.nextNode())) {
        const text = (n.textContent ?? "").toLowerCase();
        let i = text.indexOf(needle);
        while (i >= 0) {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + needle.length);
          ranges.push(r);
          i = text.indexOf(needle, i + needle.length);
        }
      }
    }
    findRangesRef.current = ranges;
    setFindCount(ranges.length);
    const idx = ranges.length ? ((findIdx % ranges.length) + ranges.length) % ranges.length : 0;
    if (H && registry && ranges.length) {
      registry.set("cv-find", new H(...ranges));
      registry.set("cv-find-current", new H(ranges[idx]!));
    }
    const cur = ranges[idx];
    if (cur && scrollerRef.current) {
      const rr = cur.getBoundingClientRect();
      const sr = scrollerRef.current.getBoundingClientRect();
      if (rr.top < sr.top + 40 || rr.bottom > sr.bottom - 40) {
        scrollerRef.current.scrollTop += rr.top - sr.top - sr.height / 3;
      }
    }
    return () => {
      registry?.delete("cv-find");
      registry?.delete("cv-find-current");
    };
  }, [findOpen, findQ, findIdx, mountKey]);

  // ---- export / read aloud ------------------------------------------
  function exportHtml() {
    const d = docRef.current;
    const boxes = [...d.containers]
      .sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
      .map((c) => {
        const pos = `left:${c.x}px;top:${c.y + HEADER_H}px;width:${c.w}px;${c.h && c.kind !== "text" ? `height:${c.h}px;` : ""}`;
        let inner = "";
        if (c.kind === "text") inner = sanitizeHtml(c.html ?? "");
        else if (c.kind === "image") inner = `<img src="${c.src}" alt="${escapeHtml(c.alt ?? "")}" style="width:100%;height:100%;object-fit:contain">`;
        else if (c.kind === "math")
          inner = katex.renderToString(c.tex ?? "", { throwOnError: false, displayMode: true, output: "mathml" });
        else if (c.kind === "audio") inner = `<audio controls src="${c.src}"></audio><div>${escapeHtml(c.name ?? "")}</div>`;
        else if (c.kind === "video") inner = `<video controls src="${c.src}" style="width:100%"></video>`;
        else if (c.kind === "file") inner = `<a download="${escapeHtml(c.name ?? "file")}" href="${c.src}">📎 ${escapeHtml(c.name ?? "file")}</a>`;
        else if (c.kind === "excalidraw") inner = `<em>Excalidraw drawing (open in Planner to view)</em>`;
        return `<div class="box" style="${pos}">${inner}</div>`;
      })
      .join("\n");
    const ink = d.ink
      .map((s) => {
        const p = strokeSvgProps(s);
        return `<path d="${p.d}" stroke="${p.stroke}" stroke-width="${p.strokeWidth}" fill="none" stroke-linecap="${p.strokeLinecap}" stroke-linejoin="round" opacity="${p.opacity}"/>`;
      })
      .join("");
    const { date, time } = fmtDate(note.createdAt);
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{margin:0;font-family:Calibri,Carlito,'Segoe UI',sans-serif;font-size:11pt;background:${d.paper.color || "#fff"};color:#1b1b1b}
.page{position:relative;width:${Math.ceil(pageW)}px;height:${Math.ceil(pageH)}px}
.box{position:absolute}.head{position:absolute;left:48px;top:20px}.head h1{margin:0;font-weight:400;font-size:20pt;border-bottom:1px solid #ccc;min-width:420px}
.head small{color:#666}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px;min-width:60px}
[data-tag]{position:relative;padding-left:24px}[data-tag]::before{position:absolute;left:0}
[data-tag=todo]::before{content:'☐'}[data-tag=todo][data-checked="1"]::before{content:'☑'}
${NOTE_TAGS.filter((t) => t.id !== "todo").map((t) => `[data-tag=${t.id}]::before{content:'${t.glyph}'}`).join("")}
svg{position:absolute;left:0;top:${HEADER_H}px;pointer-events:none}</style></head>
<body><div class="page"><div class="head"><h1>${escapeHtml(title)}</h1><small>${date} &nbsp; ${time}</small></div>
${boxes}<svg width="${Math.ceil(pageW)}" height="${Math.ceil(bodyH)}">${ink}</svg></div></body></html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title || "page").replace(/[^\w\- ]+/g, "").trim() || "page"}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function readAloud() {
    if (reading) {
      stopSpeaking();
      setReading(false);
      return;
    }
    const text = `${title}. ${canvasPlainText(JSON.stringify(docRef.current))}`;
    setReading(true);
    try {
      await speakText(text);
    } finally {
      window.setTimeout(() => setReading(false), 400);
    }
  }

  const stats = useMemo(() => {
    const t = canvasPlainText(JSON.stringify(doc));
    return { words: t.split(/\s+/).filter(Boolean).length, chars: t.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, editingBox, mountKey, dialog, savedTick]);

  // ---- lock ----------------------------------------------------------
  async function setPassword(pw: string, hint: string) {
    lockKeyRef.current = await deriveLockKey(pw, undefined, hint || undefined);
    setIsProtected(true);
    lastPlainRef.current = ""; // force a save of the encrypted envelope
    await flush();
    flash("Page is password protected");
  }

  async function removePassword() {
    lockKeyRef.current = null;
    setIsProtected(false);
    lastPlainRef.current = "";
    await flush();
    flash("Password removed");
  }

  async function lockNow() {
    if (!lockKeyRef.current) return;
    pruneEmpty(null, false);
    lastPlainRef.current = "";
    const env = await encryptCanvas(docRef.current, lockKeyRef.current);
    onContentChangeRef.current(env);
    lockKeyRef.current = null;
    docRef.current = emptyCanvasDoc();
    undoRef.current = [];
    redoRef.current = [];
    setLockedEnv(parseLocked(env));
  }

  if (apiRef) {
    apiRef.current = {
      insertImage: (src, width, height, alt) => {
        const w = Math.min(640, Math.max(60, width));
        const p = insertPoint(w);
        addContainer({ kind: "image", x: p.x, y: p.y, w, h: Math.round((w * height) / width), src, alt, name: alt });
      },
      insertText: (html) => {
        const p = insertPoint(480);
        addContainer({ kind: "text", x: p.x, y: p.y, w: 480, html: sanitizeHtml(html) });
      },
    };
  }

  // ---- render --------------------------------------------------------
  if (lockedEnv) {
    return (
      <LockScreen
        hint={lockedEnv.hint}
        onUnlock={async (pw) => {
          const { json, lock } = await decryptCanvas(lockedEnv, pw);
          docRef.current = parseCanvasDoc(json);
          lastPlainRef.current = JSON.stringify(docRef.current);
          lockKeyRef.current = lock;
          setIsProtected(true);
          setLockedEnv(null);
          setMountKey((k) => k + 1);
        }}
      />
    );
  }

  const paperStyle: CSSProperties = {
    width: pageW,
    height: pageH,
    transform: `scale(${zoom})`,
    ...(doc.paper.color ? { background: doc.paper.color, color: "#1b1b1b" } : {}),
    ...ruleBackground(doc.paper.rule, doc.paper.ruleColor ?? ""),
  };
  const created = fmtDate(note.createdAt);
  const drawMode = tool !== "type";
  const selBounds = tool === "select" ? selectionBounds() : null;
  const recSecs = recording ? Math.floor((Date.now() - recording.startedAt) / 1000) : 0;
  void recTick;
  const inTable = Boolean(currentCell());
  const sortedBoxes = [...doc.containers].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));

  return (
    <div className={`cv-root${fullscreen ? " is-fullscreen" : ""}`}>
      <div className="cv-ribbon no-print">
        <div className="cv-tabs" role="tablist">
          {(
            [
              ["home", "Home"],
              ["insert", "Insert"],
              ["draw", "Draw"],
              ["view", "View"],
              ["review", "Review"],
              ["history", "History"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`cv-tab${tab === id ? " active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
          <div className="cv-tabs-spacer" />
          {recording && (
            <button type="button" className="cv-rec" onClick={stopRecording}>
              ● {Math.floor(recSecs / 60)}:{String(recSecs % 60).padStart(2, "0")} Stop
            </button>
          )}
          {isProtected && (
            <button type="button" className="cv-rb" title="Lock page now" onClick={() => void lockNow()}>
              🔒 Lock
            </button>
          )}
          <RB title="Undo (Ctrl+Z)" onClick={undo} disabled={!undoRef.current.length}>↶</RB>
          <RB title="Redo (Ctrl+Y)" onClick={redo} disabled={!redoRef.current.length}>↷</RB>
          {!hideFullscreen && (
            <RB
              title={fullscreen ? "Exit full page view (Esc)" : "Full page view"}
              onClick={() => onFullscreenChange(!fullscreen)}
            >
              {fullscreen ? "⤡" : "⤢"}
            </RB>
          )}
        </div>

        <div className="cv-panel">
          {tab === "home" && (
            <>
              <Group label="Clipboard">
                <RB title="Cut" onClick={() => rt(() => exec("cut"))}>✂</RB>
                <RB title="Copy" onClick={() => rt(() => exec("copy"))}>⧉</RB>
                <RB
                  title="Format painter: copy formatting, then select text to apply"
                  active={Boolean(painter)}
                  onClick={() => {
                    if (painter) return setPainter(null);
                    const f = captureFormat();
                    if (!f) return flash("Click into formatted text first");
                    setPainter(f);
                    flash("Select text to paint the format onto");
                  }}
                >
                  🖌
                </RB>
              </Group>
              <Group label="Basic text">
                <div className="cv-row">
                  <select
                    className="cv-select cv-font"
                    title="Font"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) rt(() => applyFontFamily(e.target.value));
                      e.target.value = "";
                    }}
                  >
                    <option value="">Font…</option>
                    {FONTS.map((f) => (
                      <option key={f} value={f} style={{ fontFamily: f }}>
                        {f.split(",")[0]}
                      </option>
                    ))}
                  </select>
                  <select
                    className="cv-select cv-size"
                    title="Font size"
                    defaultValue=""
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (n) rt(() => applyFontSize(n));
                      e.target.value = "";
                    }}
                  >
                    <option value="">Size</option>
                    {FONT_SIZES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="cv-row">
                  <RB title="Bold (Ctrl+B)" onClick={() => rt(() => exec("bold"))}><b>B</b></RB>
                  <RB title="Italic (Ctrl+I)" onClick={() => rt(() => exec("italic"))}><i>I</i></RB>
                  <RB title="Underline (Ctrl+U)" onClick={() => rt(() => exec("underline"))}><u>U</u></RB>
                  <RB title="Strikethrough" onClick={() => rt(() => exec("strikeThrough"))}><s>ab</s></RB>
                  <RB title="Subscript" onClick={() => rt(() => exec("subscript"))}>x₂</RB>
                  <RB title="Superscript" onClick={() => rt(() => exec("superscript"))}>x²</RB>
                  <Drop label={<span className="cv-hl">ab</span>} title="Text highlight color">
                    {(close) => (
                      <Swatches
                        title="Highlight"
                        colors={HIGHLIGHTS}
                        onPick={(c) => {
                          rt(() => exec("hiliteColor", c));
                          close();
                        }}
                      />
                    )}
                  </Drop>
                  <Drop label={<span className="cv-fc">A</span>} title="Font color">
                    {(close) => (
                      <Swatches
                        title="Font color"
                        colors={TEXT_COLORS}
                        onPick={(c) => {
                          rt(() => exec("foreColor", c));
                          close();
                        }}
                      />
                    )}
                  </Drop>
                  <RB
                    title="Clear formatting"
                    onClick={() =>
                      rt(() => {
                        const root = exec("removeFormat");
                        exec("unlink");
                        return root;
                      })
                    }
                  >
                    A̸
                  </RB>
                </div>
              </Group>
              <Group label="Paragraph">
                <div className="cv-row">
                  <RB title="Bullets (Ctrl+.)" onClick={() => rt(() => exec("insertUnorderedList"))}>•≡</RB>
                  <RB title="Numbering (Ctrl+/)" onClick={() => rt(() => exec("insertOrderedList"))}>1≡</RB>
                  <RB title="Decrease indent (Shift+Tab)" onClick={() => rt(() => exec("outdent"))}>⇤</RB>
                  <RB title="Increase indent (Tab)" onClick={() => rt(() => exec("indent"))}>⇥</RB>
                </div>
                <div className="cv-row">
                  <RB title="Align left" onClick={() => rt(() => exec("justifyLeft"))}>⯇≡</RB>
                  <RB title="Center" onClick={() => rt(() => exec("justifyCenter"))}>≡</RB>
                  <RB title="Align right" onClick={() => rt(() => exec("justifyRight"))}>≡⯈</RB>
                </div>
              </Group>
              <Group label="Styles">
                <div className="cv-styles">
                  {STYLE_OPTIONS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`cv-style cv-style-${s.id}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => rt(() => exec("formatBlock", s.block))}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </Group>
              <Group label="Tags">
                <RB title="To Do tag (Ctrl+1)" wide onClick={() => rt(() => toggleTag("todo"))}>☑ To Do</RB>
                <Drop label="🏷 Tags" title="Note tags" wide>
                  {(close) => (
                    <div className="cv-taglist">
                      {NOTE_TAGS.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className="cv-menu-item"
                          onClick={() => {
                            rt(() => toggleTag(t.id));
                            close();
                          }}
                        >
                          <span className={`cv-tag-glyph tag-${t.id}`}>{t.glyph}</span>
                          {t.label}
                          {t.key && <kbd>Ctrl+{t.key}</kbd>}
                        </button>
                      ))}
                    </div>
                  )}
                </Drop>
                <RB title="Find tags across your notebooks" wide onClick={() => setDialog("tags")}>🔎 Find tags</RB>
                <RB title="Create a Planner task from this line" wide onClick={() => void createTaskFromLine()}>
                  ✓→ Task
                </RB>
              </Group>
            </>
          )}

          {tab === "insert" && (
            <>
              <Group label="Tables">
                <Drop label="▦ Table" title="Insert table" wide>
                  {(close) => <TablePicker onPick={(r, c) => { insertTable(r, c); close(); }} />}
                </Drop>
                {inTable && (
                  <Drop label="Table tools" title="Table tools" wide>
                    {(close) => (
                      <div className="cv-taglist">
                        {(
                          [
                            ["row-above", "Insert row above"],
                            ["row-below", "Insert row below"],
                            ["col-left", "Insert column left"],
                            ["col-right", "Insert column right"],
                            ["toggle-header", "Toggle header row"],
                            ["del-row", "Delete row"],
                            ["del-col", "Delete column"],
                            ["del-table", "Delete table"],
                          ] as [TableOp, string][]
                        ).map(([op, label]) => (
                          <button
                            key={op}
                            type="button"
                            className="cv-menu-item"
                            onClick={() => {
                              rt(() => tableOp(op));
                              close();
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  </Drop>
                )}
              </Group>
              <Group label="Files">
                <RB title="Attach a file" wide onClick={() => void pickFiles("*/*").then((f) => insertFiles(f))}>📎 File</RB>
                <RB title="Insert picture" wide onClick={() => void pickFiles("image/*").then((f) => insertFiles(f))}>🖼 Picture</RB>
                <RB title="Take a photo" wide onClick={() => void pickFiles("image/*", "environment").then((f) => insertFiles(f))}>📷 Camera</RB>
              </Group>
              <Group label="Links">
                <RB title="Insert link (Ctrl+K)" wide onClick={insertLink}>🔗 Link</RB>
                <RB title="Link to another page" wide onClick={() => setDialog("link-page")}>📄 Page link</RB>
              </Group>
              <Group label="Recording">
                <RB title="Record audio" wide disabled={Boolean(recording)} onClick={() => void startRecording("audio")}>🎙 Audio</RB>
                <RB title="Record video" wide disabled={Boolean(recording)} onClick={() => void startRecording("video")}>🎥 Video</RB>
              </Group>
              <Group label="Time stamp">
                <RB title="Insert date (Alt+Shift+D)" wide onClick={() => insertDateTime("date")}>Date</RB>
                <RB title="Insert time (Alt+Shift+T)" wide onClick={() => insertDateTime("time")}>Time</RB>
                <RB title="Insert date & time (Alt+Shift+F)" wide onClick={() => insertDateTime("both")}>Date &amp; Time</RB>
              </Group>
              <Group label="Content">
                <RB title="Insert an Excalidraw drawing" wide onClick={insertDrawing}>✏️ Excalidraw</RB>
                <RB title="Insert equation (TeX)" wide onClick={insertMath}>∑ Equation</RB>
                <Drop label="Ω Symbol" title="Insert symbol" wide>
                  {(close) => (
                    <div className="cv-symbols">
                      {SYMBOLS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          className="cv-symbol"
                          onClick={() => {
                            insertPlain(s);
                            close();
                          }}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </Drop>
                <RB title="Insert horizontal line" wide onClick={() => insertRich("<hr><div><br></div>")}>― Line</RB>
              </Group>
              <Group label="Pages">
                <RB title="Page templates" wide onClick={() => setDialog("templates")}>🗐 Templates</RB>
              </Group>
            </>
          )}

          {tab === "draw" && (
            <>
              <Group label="Tools">
                <RB title="Type (click anywhere to write)" wide active={tool === "type"} onClick={() => setTool("type")}>𝐓 Type</RB>
                <RB title="Lasso select ink and boxes" wide active={tool === "select"} onClick={() => setTool("select")}>⬚ Select</RB>
                <RB title="Eraser" wide active={tool === "eraser"} onClick={() => setTool("eraser")}>⌫ Eraser</RB>
              </Group>
              <Group label="Pens">
                <RB title="Pen" wide active={tool === "pen"} onClick={() => setTool("pen")}>🖊 Pen</RB>
                <RB title="Highlighter" wide active={tool === "highlighter"} onClick={() => setTool("highlighter")}>🖍 Highlighter</RB>
                <select
                  className="cv-select"
                  title="Thickness"
                  value={inkWidth}
                  onChange={(e) => setInkWidth(Number(e.target.value))}
                >
                  {[1, 1.5, 2.5, 4, 6, 9, 14].map((w) => (
                    <option key={w} value={w}>
                      {w} px
                    </option>
                  ))}
                </select>
              </Group>
              <Group label="Color">
                <Swatches title="Ink color" colors={INK_COLORS} current={inkColor} onPick={setInkColor} />
                <input
                  type="color"
                  className="cv-colorpick"
                  title="Custom color"
                  value={inkColor}
                  onChange={(e) => setInkColor(e.target.value)}
                />
              </Group>
              <Group label="Shapes">
                <RB title="Line" active={tool === "line"} onClick={() => setTool("line")}>╱</RB>
                <RB title="Arrow" active={tool === "arrow"} onClick={() => setTool("arrow")}>➚</RB>
                <RB title="Rectangle" active={tool === "rect"} onClick={() => setTool("rect")}>▭</RB>
                <RB title="Ellipse" active={tool === "ellipse"} onClick={() => setTool("ellipse")}>◯</RB>
              </Group>
              <Group label="Edit">
                <RB
                  title="Delete selection"
                  wide
                  disabled={!selected.strokes.size && !selected.boxes.size}
                  onClick={deleteSelection}
                >
                  Delete
                </RB>
                <RB
                  title="Remove all ink from this page"
                  wide
                  disabled={!doc.ink.length}
                  onClick={() => {
                    if (confirm("Remove all ink from this page?")) commit((d) => (d.ink = []));
                  }}
                >
                  Clear ink
                </RB>
                <RB title="Insert a full Excalidraw drawing" wide onClick={insertDrawing}>✏️ Excalidraw</RB>
              </Group>
            </>
          )}

          {tab === "view" && (
            <>
              <Group label="Zoom">
                <RB title="Zoom out" onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(2)))}>−</RB>
                <RB title="Reset zoom" wide onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</RB>
                <RB title="Zoom in" onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))}>+</RB>
                <RB
                  title="Fit page width"
                  wide
                  onClick={() => setZoom(Math.max(0.3, Math.min(3, (viewport.w - 24) / Math.max(800, maxX + 48))))}
                >
                  Page width
                </RB>
              </Group>
              <Group label="Page color">
                <div className="cv-swatches">
                  {PAPER_COLORS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className={`cv-swatch${doc.paper.color === p.color ? " active" : ""}${p.color ? "" : " none"}`}
                      style={p.color ? { background: p.color } : undefined}
                      title={p.label}
                      aria-label={p.label}
                      onClick={() => commit((d) => (d.paper.color = p.color))}
                    />
                  ))}
                </div>
              </Group>
              <Group label="Rule lines">
                <select
                  className="cv-select"
                  value={doc.paper.rule}
                  onChange={(e) => commit((d) => (d.paper.rule = e.target.value as CanvasRule))}
                >
                  {CANVAS_RULES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <input
                  type="color"
                  className="cv-colorpick"
                  title="Rule line color"
                  value={doc.paper.ruleColor || "#8cb4dc"}
                  onChange={(e) => commit((d) => (d.paper.ruleColor = e.target.value), false)}
                />
              </Group>
              <Group label="Window">
                <RB title="Full page view" wide active={fullscreen} onClick={() => onFullscreenChange(!fullscreen)}>
                  ⤢ Full page
                </RB>
                <RB title="Immersive reader: read the page aloud" wide active={reading} onClick={() => void readAloud()}>
                  {reading ? "■ Stop reading" : "🔊 Read aloud"}
                </RB>
              </Group>
            </>
          )}

          {tab === "review" && (
            <>
              <Group label="Proofing">
                <RB title="Spell check" wide active={spell} onClick={() => { setSpell((v) => !v); setMountKey((k) => k + 1); }}>
                  ABC✓ Spelling
                </RB>
                <RB title="Find on page (Ctrl+F)" wide onClick={() => setFindOpen(true)}>🔍 Find</RB>
              </Group>
              <Group label="Tags">
                <RB title="Tag summary" wide onClick={() => setDialog("tags")}>🏷 Tag summary</RB>
              </Group>
              <Group label="Speech">
                <RB title="Read aloud" wide active={reading} onClick={() => void readAloud()}>
                  {reading ? "■ Stop" : "🔊 Read aloud"}
                </RB>
              </Group>
              <Group label="Statistics">
                <div className="cv-stat">
                  {stats.words} words · {stats.chars} characters
                  <br />
                  {doc.containers.length} items · {doc.ink.length} ink strokes
                </div>
              </Group>
            </>
          )}

          {tab === "history" && (
            <>
              <Group label="Versions">
                <RB title="Page versions saved on this device" wide disabled={isProtected} onClick={() => setDialog("versions")}>
                  🕘 Page versions
                </RB>
                <RB
                  title="Save a version now"
                  wide
                  disabled={isProtected}
                  onClick={() =>
                    void snapshotVersion(note.id, JSON.stringify(docRef.current), true).then(() =>
                      flash("Version saved"),
                    )
                  }
                >
                  Snapshot
                </RB>
              </Group>
              <Group label="Protection">
                {isProtected ? (
                  <>
                    <RB title="Lock now" wide onClick={() => void lockNow()}>🔒 Lock now</RB>
                    <RB
                      title="Remove password"
                      wide
                      onClick={() => {
                        if (confirm("Remove the password? The page will be stored unencrypted.")) void removePassword();
                      }}
                    >
                      Remove password
                    </RB>
                  </>
                ) : (
                  <RB title="Password protect this page" wide onClick={() => setDialog("lock")}>🔐 Password protect</RB>
                )}
              </Group>
              <Group label="Export">
                <RB title="Download as HTML" wide onClick={exportHtml}>⤓ HTML</RB>
                <RB
                  title="Download page data (JSON)"
                  wide
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(docRef.current)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    downloadDataUrl(`${title || "page"}.canvas.json`, url);
                    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
                  }}
                >
                  ⤓ JSON
                </RB>
                <RB title="Print / save as PDF" wide onClick={() => window.print()}>🖨 Print</RB>
              </Group>
            </>
          )}
        </div>
      </div>

      {findOpen && (
        <div className="cv-findbar no-print">
          <input
            autoFocus
            className="input"
            placeholder="Find on page"
            value={findQ}
            onChange={(e) => {
              setFindQ(e.target.value);
              setFindIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") setFindIdx((i) => i + (e.shiftKey ? -1 : 1));
              if (e.key === "Escape") setFindOpen(false);
            }}
          />
          <span className="entity-meta">
            {findCount ? `${(((findIdx % findCount) + findCount) % findCount) + 1} of ${findCount}` : findQ ? "No matches" : ""}
          </span>
          <button type="button" className="btn ghost" onClick={() => setFindIdx((i) => i - 1)} disabled={!findCount}>↑</button>
          <button type="button" className="btn ghost" onClick={() => setFindIdx((i) => i + 1)} disabled={!findCount}>↓</button>
          <button type="button" className="btn ghost" onClick={() => setFindOpen(false)}>✕</button>
        </div>
      )}

      <div
        ref={scrollerRef}
        className="cv-scroller"
        onPaste={(e) => void onPaste(e)}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={onDrop}
        onWheel={(e) => {
          if (!e.ctrlKey) return;
          e.preventDefault();
          setZoom((z) => Math.min(3, Math.max(0.3, +(z - Math.sign(e.deltaY) * 0.1).toFixed(2))));
        }}
      >
        <div className="cv-zoom" style={{ width: pageW * zoom, height: pageH * zoom }}>
          <div className={`cv-paper${doc.paper.color ? " has-color" : ""}`} style={paperStyle}>
            <div className="cv-header">
              <input
                className="cv-title"
                value={title}
                placeholder="Page title"
                aria-label="Page title"
                onChange={(e) => onTitleChange(e.target.value)}
              />
              <div className="cv-dates">
                <span>{created.date}</span>
                <span>{created.time}</span>
              </div>
            </div>

            <div
              ref={bodyRef}
              className={`cv-body tool-${tool}`}
              style={{ height: bodyH }}
              onPointerDown={onBodyPointerDown}
              onPointerMove={onBodyPointerMove}
              onPointerUp={onBodyPointerUp}
              onPointerCancel={onBodyPointerUp}
            >
              {sortedBoxes.map((c) => (
                <Box
                  key={`${c.id}:${mountKey}`}
                  c={c}
                  selected={selected.boxes.has(c.id)}
                  editing={editingBox === c.id}
                  inert={drawMode}
                  onDrag={(e) => startDrag(e, c)}
                  onResize={(e, corner) => startResize(e, c, corner)}
                  onDelete={() => removeContainers(new Set([c.id]))}
                  onFront={() => reorder(c, true)}
                  onBack={() => reorder(c, false)}
                  onDuplicate={() => duplicate(c)}
                  onSelect={() => setSelected({ strokes: new Set(), boxes: new Set([c.id]) })}
                >
                  {c.kind === "text" && (
                    <RichText
                      id={c.id}
                      html={c.html ?? ""}
                      spellcheck={spell}
                      onInput={onTextInput}
                      onFocus={onTextFocus}
                      onKeyDown={onTextKeyDown}
                      onOpenLink={(href) => {
                        if (href.startsWith("/notes/")) navigate(href);
                        else window.open(href, "_blank", "noopener,noreferrer");
                      }}
                    />
                  )}
                  {c.kind === "image" && (
                    <img className="cv-img" src={c.src} alt={c.alt ?? ""} draggable={false} style={{ height: c.h }} />
                  )}
                  {c.kind === "file" && (
                    <div className="cv-file">
                      <span className="cv-file-icon">📎</span>
                      <div className="cv-file-meta">
                        <strong>{c.name}</strong>
                        <span>{c.size ? formatBytes(c.size) : c.mime}</span>
                      </div>
                      <button type="button" className="btn secondary" onClick={() => c.src && downloadDataUrl(c.name ?? "file", c.src)}>
                        Save
                      </button>
                      {c.src && /^(application\/pdf|text\/|image\/)/.test(c.mime ?? "") && (
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => {
                            void fetch(c.src!).then((r) => r.blob()).then((b) => {
                              const url = URL.createObjectURL(b);
                              window.open(url, "_blank", "noopener");
                              window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
                            });
                          }}
                        >
                          Open
                        </button>
                      )}
                    </div>
                  )}
                  {c.kind === "audio" && (
                    <div className="cv-media">
                      <audio controls src={c.src} preload="metadata" />
                      <div className="cv-media-name">🎙 {c.name}</div>
                    </div>
                  )}
                  {c.kind === "video" && (
                    <div className="cv-media">
                      <video controls src={c.src} preload="metadata" />
                      <div className="cv-media-name">🎥 {c.name}</div>
                    </div>
                  )}
                  {c.kind === "math" &&
                    (mathEditing === c.id ? (
                      <div className="cv-math-edit">
                        <textarea
                          autoFocus
                          className="input"
                          value={c.tex ?? ""}
                          placeholder="TeX, e.g. \int_0^1 x^2\,dx = \frac13"
                          onChange={(e) => updateContainer(c.id, { tex: e.target.value }, false)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) setMathEditing(null);
                          }}
                        />
                        <MathView tex={c.tex ?? ""} />
                        <button type="button" className="btn secondary" onClick={() => setMathEditing(null)}>
                          Done
                        </button>
                      </div>
                    ) : (
                      <div onDoubleClick={() => setMathEditing(c.id)} title="Double-click to edit">
                        <MathView tex={c.tex ?? ""} />
                      </div>
                    ))}
                  {c.kind === "excalidraw" && (
                    <div className="cv-drawing" style={{ height: c.h ?? 420 }}>
                      <Suspense fallback={<div className="empty">Loading drawing…</div>}>
                        <ExcalidrawPad
                          key={`${c.id}:${drawingEditing === c.id ? "edit" : "view"}`}
                          noteId={`${note.id}-cv-${c.id}`}
                          content={c.scene ?? ""}
                          readOnly={drawingEditing !== c.id}
                          onSceneChange={(scene) => updateContainer(c.id, { scene }, false)}
                        />
                      </Suspense>
                      {drawingEditing === c.id ? (
                        <button type="button" className="btn secondary cv-drawing-done" onClick={() => setDrawingEditing(null)}>
                          Done
                        </button>
                      ) : (
                        <button type="button" className="cv-drawing-open" onClick={() => setDrawingEditing(c.id)}>
                          Click to edit drawing
                        </button>
                      )}
                    </div>
                  )}
                </Box>
              ))}

              <svg
                className={`cv-ink${drawMode ? " live" : ""}`}
                width={pageW}
                height={bodyH}
                style={{ touchAction: drawMode && !penSeenRef.current ? "none" : drawMode ? "pan-x pan-y" : undefined }}
              >
                {doc.ink.map((s) => (
                  <path key={s.id} {...strokeSvgProps(s)} className={selected.strokes.has(s.id) ? "sel" : undefined} />
                ))}
                {draft && <path {...strokeSvgProps(draft)} />}
                {marquee && (
                  <rect className="cv-marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} />
                )}
                {selBounds && (
                  <rect
                    className="cv-selbox"
                    x={selBounds.x - 4}
                    y={selBounds.y - 4}
                    width={selBounds.w + 8}
                    height={selBounds.h + 8}
                  />
                )}
              </svg>
            </div>
          </div>
        </div>
      </div>

      <div className="cv-status no-print">
        <span>{stats.words} words</span>
        <span>{Math.round(zoom * 100)}%</span>
        {tool !== "type" && <span>Tool: {tool}</span>}
        {isProtected && <span>🔒 Encrypted</span>}
        {painter && <span>Format painter on</span>}
        <span className="cv-status-hint">Click anywhere to type · Ctrl+1–9 tags · Ctrl+click links</span>
      </div>

      {recording?.kind === "video" && (
        <video ref={previewVideoRef} className="cv-rec-preview" autoPlay muted playsInline />
      )}
      {toast && <div className="cv-toast" role="status">{toast}</div>}

      {dialog === "tags" && (
        <TagSummary
          currentNoteId={note.id}
          currentTitle={title}
          currentDoc={docRef.current}
          onClose={() => setDialog(null)}
          onOpen={(id) => {
            setDialog(null);
            if (id !== note.id) navigate(`/notes/${id}`);
          }}
        />
      )}
      {dialog === "versions" && (
        <VersionsDialog
          noteId={note.id}
          onClose={() => setDialog(null)}
          onRestore={(content) => {
            pushUndo();
            replaceDoc(parseCanvasDoc(content));
            setDialog(null);
            flash("Version restored (Undo to go back)");
          }}
        />
      )}
      {dialog === "lock" && (
        <PasswordDialog
          onClose={() => setDialog(null)}
          onSet={(pw, hint) => {
            setDialog(null);
            void setPassword(pw, hint);
          }}
        />
      )}
      {dialog === "link-page" && (
        <PageLinkDialog
          excludeId={note.id}
          onClose={() => setDialog(null)}
          onPick={(n) => {
            setDialog(null);
            insertRich(
              `<a href="/notes/${escapeHtml(n.id)}" data-wiki="[[${escapeHtml(n.title)}]]">${escapeHtml(n.title)}</a>&nbsp;`,
            );
          }}
        />
      )}
      {dialog === "templates" && (
        <Modal title="Page templates" onClose={() => setDialog(null)}>
          <div className="cv-templates">
            {CANVAS_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                className="cv-template"
                onClick={() => {
                  const empty = !docRef.current.containers.length && !docRef.current.ink.length;
                  if (!empty && !confirm("Replace this page's content with the template? (Undo restores it)")) return;
                  pushUndo();
                  replaceDoc(t.build());
                  setDialog(null);
                }}
              >
                <strong>{t.label}</strong>
                <span>{t.description}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Box chrome                                                          */
/* ------------------------------------------------------------------ */

function Box({
  c,
  selected,
  editing,
  inert,
  children,
  onDrag,
  onResize,
  onDelete,
  onFront,
  onBack,
  onDuplicate,
  onSelect,
}: {
  c: CanvasContainer;
  selected: boolean;
  editing: boolean;
  inert: boolean;
  children: ReactNode;
  onDrag: (e: RPointerEvent) => void;
  onResize: (e: RPointerEvent, corner: boolean) => void;
  onDelete: () => void;
  onFront: () => void;
  onBack: () => void;
  onDuplicate: () => void;
  onSelect: () => void;
}) {
  const media = c.kind !== "text";
  return (
    <div
      className={`cv-box kind-${c.kind}${selected ? " selected" : ""}${editing ? " editing" : ""}${inert ? " inert" : ""}`}
      data-wrap={c.id}
      style={{ left: c.x, top: c.y, width: c.w, zIndex: 1 + (c.z ?? 0) }}
      onPointerDown={(e) => {
        if (inert) return;
        e.stopPropagation();
        if (media) onSelect();
      }}
    >
      <div className="cv-box-bar no-print" onPointerDown={onDrag} title="Drag to move">
        <span className="cv-grip">⋯</span>
        {selected && (
          <span className="cv-box-actions" onPointerDown={(e) => e.stopPropagation()}>
            <button type="button" title="Bring to front" onClick={onFront}>⬆</button>
            <button type="button" title="Send to back" onClick={onBack}>⬇</button>
            <button type="button" title="Duplicate" onClick={onDuplicate}>⧉</button>
            <button type="button" title="Delete" onClick={onDelete}>✕</button>
          </span>
        )}
      </div>
      {children}
      <div
        className="cv-resize-e no-print"
        onPointerDown={(e) => onResize(e, false)}
        title="Drag to resize width"
      />
      {media && (
        <div
          className="cv-resize-se no-print"
          onPointerDown={(e) => onResize(e, true)}
          title="Drag to resize"
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dialogs                                                             */
/* ------------------------------------------------------------------ */

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="cv-modal-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cv-modal" role="dialog" aria-label={title}>
        <div className="cv-modal-head">
          <h3>{title}</h3>
          <button type="button" className="btn ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="cv-modal-body">{children}</div>
      </div>
    </div>
  );
}

function TablePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [hover, setHover] = useState<[number, number]>([0, 0]);
  return (
    <div className="cv-tablepick">
      <div className="cv-tablegrid">
        {Array.from({ length: 8 }, (_, r) =>
          Array.from({ length: 8 }, (_, c) => (
            <button
              key={`${r}-${c}`}
              type="button"
              className={r < hover[0] && c < hover[1] ? "on" : ""}
              onMouseEnter={() => setHover([r + 1, c + 1])}
              onClick={() => onPick(r + 1, c + 1)}
              aria-label={`${r + 1} by ${c + 1} table`}
            />
          )),
        )}
      </div>
      <div className="entity-meta">{hover[0] ? `${hover[0]} × ${hover[1]}` : "Pick a size"}</div>
    </div>
  );
}

type TagHit = { noteId: string; noteTitle: string; tag: string; text: string; checked: boolean };

function collectTags(noteId: string, noteTitle: string, doc: CanvasDoc): TagHit[] {
  const out: TagHit[] = [];
  const parser = new DOMParser();
  for (const c of [...doc.containers].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (c.kind !== "text" || !c.html || !c.html.includes("data-tag")) continue;
    const d = parser.parseFromString(c.html, "text/html");
    for (const el of Array.from(d.querySelectorAll<HTMLElement>("[data-tag]"))) {
      const text = (el.textContent ?? "").trim();
      if (!text) continue;
      out.push({
        noteId,
        noteTitle,
        tag: el.dataset.tag ?? "",
        text,
        checked: el.dataset.checked === "1",
      });
    }
  }
  return out;
}

function TagSummary({
  currentNoteId,
  currentTitle,
  currentDoc,
  onClose,
  onOpen,
}: {
  currentNoteId: string;
  currentTitle: string;
  currentDoc: CanvasDoc;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const [scope, setScope] = useState<"page" | "all">("all");
  const [hideDone, setHideDone] = useState(false);
  const [hits, setHits] = useState<TagHit[] | null>(null);
  useEffect(() => {
    let alive = true;
    const local = collectTags(currentNoteId, currentTitle, currentDoc);
    if (scope === "page") {
      setHits(local);
      return;
    }
    setHits(null);
    void api.notes
      .list({ archived: false, fields: "full" })
      .then((rows) => {
        if (!alive) return;
        const all: TagHit[] = [...local];
        for (const n of rows) {
          if (n.id === currentNoteId || n.contentFormat !== "canvas") continue;
          if (isLockedCanvas(n.content)) continue;
          all.push(...collectTags(n.id, n.title, parseCanvasDoc(n.content)));
        }
        setHits(all);
      })
      .catch(() => alive && setHits(local));
    return () => {
      alive = false;
    };
  }, [scope, currentNoteId, currentTitle, currentDoc]);

  const groups = useMemo(() => {
    const m = new Map<string, TagHit[]>();
    for (const h of hits ?? []) {
      if (hideDone && h.checked) continue;
      const list = m.get(h.tag) ?? [];
      list.push(h);
      m.set(h.tag, list);
    }
    return NOTE_TAGS.filter((t) => m.has(t.id)).map((t) => ({ tag: t, items: m.get(t.id)! }));
  }, [hits, hideDone]);

  return (
    <Modal title="Tag summary" onClose={onClose}>
      <div className="cv-tagsum-controls">
        <select className="select" value={scope} onChange={(e) => setScope(e.target.value as "page" | "all")}>
          <option value="all">All canvas pages</option>
          <option value="page">This page</option>
        </select>
        <label>
          <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> Hide completed
        </label>
      </div>
      {hits === null ? (
        <p className="entity-meta">Searching…</p>
      ) : groups.length === 0 ? (
        <p className="entity-meta">No tagged notes yet. Put the cursor on a line and press Ctrl+1 for a To Do.</p>
      ) : (
        groups.map(({ tag, items }) => (
          <section key={tag.id} className="cv-tagsum-group">
            <h4>
              <span className={`cv-tag-glyph tag-${tag.id}`}>{tag.glyph}</span> {tag.label}
              <span className="entity-meta"> · {items.length}</span>
            </h4>
            <ul>
              {items.map((h, i) => (
                <li key={`${h.noteId}-${i}`}>
                  <button type="button" className="cv-tagsum-item" onClick={() => onOpen(h.noteId)}>
                    {h.tag === "todo" && <span>{h.checked ? "☑" : "☐"}</span>}
                    <span className={h.checked ? "done" : ""}>{h.text}</span>
                    <em>{h.noteTitle}</em>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Modal>
  );
}

function VersionsDialog({
  noteId,
  onClose,
  onRestore,
}: {
  noteId: string;
  onClose: () => void;
  onRestore: (content: string) => void;
}) {
  const [versions, setVersions] = useState<CanvasVersion[] | null>(null);
  const [preview, setPreview] = useState<CanvasVersion | null>(null);
  useEffect(() => {
    void listVersions(noteId).then(setVersions);
  }, [noteId]);
  return (
    <Modal title="Page versions" onClose={onClose}>
      <p className="entity-meta">
        Versions are saved on this device every few minutes while you edit (up to 40).
      </p>
      {versions === null ? (
        <p className="entity-meta">Loading…</p>
      ) : versions.length === 0 ? (
        <p className="entity-meta">No versions yet.</p>
      ) : (
        <div className="cv-versions">
          <ul>
            {versions.map((v) => (
              <li key={v.id} className={preview?.id === v.id ? "active" : ""}>
                <button type="button" className="cv-version" onClick={() => setPreview(v)}>
                  {new Date(v.at).toLocaleString()} <span className="entity-meta">{formatBytes(v.bytes)}</span>
                </button>
              </li>
            ))}
          </ul>
          {preview && (
            <div className="cv-version-preview">
              <pre>{canvasPlainText(preview.content).slice(0, 4000) || "(no text — ink or media only)"}</pre>
              <button type="button" className="btn" onClick={() => onRestore(preview.content)}>
                Restore this version
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function PasswordDialog({
  onClose,
  onSet,
}: {
  onClose: () => void;
  onSet: (pw: string, hint: string) => void;
}) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [hint, setHint] = useState("");
  const err = pw && pw2 && pw !== pw2 ? "Passwords don't match" : pw && pw.length < 4 ? "Use at least 4 characters" : "";
  return (
    <Modal title="Password protect this page" onClose={onClose}>
      <form
        className="cv-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!err && pw && pw === pw2) onSet(pw, hint.trim());
        }}
      >
        <p className="entity-meta">
          The page is encrypted in your browser (AES-256). <strong>If you forget the password the page cannot be recovered.</strong> Locked pages are
          excluded from search, tag summaries and page versions.
        </p>
        <input className="input" type="password" autoFocus placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
        <input className="input" type="password" placeholder="Confirm password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        <input className="input" placeholder="Hint (optional, stored unencrypted)" value={hint} onChange={(e) => setHint(e.target.value)} />
        {err && <p className="settings-field-error">{err}</p>}
        <button className="btn" type="submit" disabled={Boolean(err) || !pw || pw !== pw2}>
          Protect page
        </button>
      </form>
    </Modal>
  );
}

function PageLinkDialog({
  excludeId,
  onClose,
  onPick,
}: {
  excludeId: string;
  onClose: () => void;
  onPick: (n: { id: string; title: string }) => void;
}) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    void api.notes.list({ archived: false }).then((r) =>
      setRows(r.filter((n) => n.id !== excludeId).map((n) => ({ id: n.id, title: n.title }))),
    );
  }, [excludeId]);
  const shown = rows.filter((r) => r.title.toLowerCase().includes(q.toLowerCase())).slice(0, 60);
  return (
    <Modal title="Link to page" onClose={onClose}>
      <input className="input" autoFocus placeholder="Search pages" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="cv-pagelinks">
        {shown.map((r) => (
          <li key={r.id}>
            <button type="button" className="cv-menu-item" onClick={() => onPick(r)}>
              {r.title}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function LockScreen({
  hint,
  onUnlock,
}: {
  hint?: string;
  onUnlock: (pw: string) => Promise<void>;
}) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="cv-root cv-locked">
      <form
        className="cv-lockcard"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          onUnlock(pw)
            .catch(() => setErr("Wrong password"))
            .finally(() => setBusy(false));
        }}
      >
        <div className="cv-lock-icon">🔒</div>
        <h3>This page is password protected</h3>
        {hint && <p className="entity-meta">Hint: {hint}</p>}
        <input className="input" type="password" autoFocus placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="settings-field-error">{err}</p>}
        <button className="btn" type="submit" disabled={!pw || busy}>
          {busy ? "Unlocking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}
