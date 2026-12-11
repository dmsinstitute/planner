/**
 * Canvas pages — OneNote-style freeform notebook pages.
 *
 * Stored as JSON in `notes.content` when `contentFormat === "canvas"`.
 * Containers are absolutely positioned on an unbounded page; ink strokes sit
 * on their own layer. A locked page replaces the whole document with an
 * AES-GCM envelope (`type: "canvas-locked"`) — the server never sees plaintext.
 */

export type CanvasRule =
  | "none"
  | "narrow"
  | "college"
  | "wide"
  | "grid-small"
  | "grid-medium"
  | "grid-large";

export type CanvasContainerKind =
  | "text"
  | "image"
  | "file"
  | "audio"
  | "video"
  | "math"
  | "excalidraw";

export type CanvasContainer = {
  id: string;
  kind: CanvasContainerKind;
  x: number;
  y: number;
  /** Width in page px. Height is intrinsic except for media / drawings. */
  w: number;
  h?: number;
  /** text: sanitized HTML */
  html?: string;
  /** image / file / audio / video: data URL */
  src?: string;
  /** file / audio / video display name */
  name?: string;
  mime?: string;
  size?: number;
  /** math: TeX source */
  tex?: string;
  /** excalidraw: serialized scene JSON */
  scene?: string;
  /** image alt text */
  alt?: string;
  z?: number;
};

export type CanvasStrokeTool =
  | "pen"
  | "highlighter"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse";

export type CanvasStroke = {
  id: string;
  tool: CanvasStrokeTool;
  color: string;
  width: number;
  /** [x, y, pressure] in page px */
  points: [number, number, number][];
};

export type CanvasDoc = {
  type: "canvas";
  version: 1;
  paper: { color: string; rule: CanvasRule; ruleColor?: string };
  /** Page width hint in px (0 = fit window). */
  pageWidth?: number;
  containers: CanvasContainer[];
  ink: CanvasStroke[];
};

export type CanvasLockedDoc = {
  type: "canvas-locked";
  version: 1;
  salt: string;
  iv: string;
  data: string;
  hint?: string;
};

export const CANVAS_RULES: { id: CanvasRule; label: string }[] = [
  { id: "none", label: "No lines" },
  { id: "narrow", label: "Narrow ruled" },
  { id: "college", label: "College ruled" },
  { id: "wide", label: "Wide ruled" },
  { id: "grid-small", label: "Small grid" },
  { id: "grid-medium", label: "Medium grid" },
  { id: "grid-large", label: "Large grid" },
];

export function emptyCanvasDoc(): CanvasDoc {
  return {
    type: "canvas",
    version: 1,
    paper: { color: "", rule: "none" },
    containers: [],
    ink: [],
  };
}

export function isLockedCanvas(raw: string): boolean {
  return raw.trimStart().startsWith('{"type":"canvas-locked"');
}

export function parseCanvasDoc(raw: string): CanvasDoc {
  if (!raw || !raw.trim()) return emptyCanvasDoc();
  try {
    const parsed = JSON.parse(raw) as Partial<CanvasDoc>;
    if (!parsed || parsed.type !== "canvas") return emptyCanvasDoc();
    return {
      type: "canvas",
      version: 1,
      paper: {
        color: parsed.paper?.color ?? "",
        rule: parsed.paper?.rule ?? "none",
        ruleColor: parsed.paper?.ruleColor,
      },
      pageWidth: parsed.pageWidth,
      containers: Array.isArray(parsed.containers) ? parsed.containers : [],
      ink: Array.isArray(parsed.ink) ? parsed.ink : [],
    };
  } catch {
    return emptyCanvasDoc();
  }
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  apos: "'",
  nbsp: " ",
};

/** DOM-free HTML → text, good enough for search and previews. */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote|\/pre)\s*\/?>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, (m, e: string) => {
      if (e in ENTITIES) return ENTITIES[e]!;
      if (e.startsWith("#x")) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (e.startsWith("#")) return String.fromCodePoint(parseInt(e.slice(1), 10));
      return m;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Searchable text of a canvas page (text containers in reading order + names). */
export function canvasPlainText(raw: string): string {
  if (isLockedCanvas(raw)) return "";
  const doc = parseCanvasDoc(raw);
  const ordered = [...doc.containers].sort((a, b) => a.y - b.y || a.x - b.x);
  const parts: string[] = [];
  for (const c of ordered) {
    if (c.kind === "text" && c.html) parts.push(htmlToPlainText(c.html));
    else if (c.kind === "math" && c.tex) parts.push(c.tex);
    else if ((c.kind === "file" || c.kind === "audio" || c.kind === "video") && c.name)
      parts.push(c.name);
    else if (c.kind === "image" && c.alt) parts.push(c.alt);
  }
  return parts.filter(Boolean).join("\n\n");
}

/** Plain text used for list previews / search for any note format. */
export function noteSearchText(content: string, contentFormat: string): string {
  if (contentFormat === "excalidraw") return "";
  if (contentFormat === "canvas") return canvasPlainText(content);
  return content;
}
