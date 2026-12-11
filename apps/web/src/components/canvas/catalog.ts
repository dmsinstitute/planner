/** Static catalogs for the canvas ribbon: note tags, templates, fonts, symbols. */
import type { CanvasContainer, CanvasDoc } from "@dms/shared";
import { emptyCanvasDoc } from "@dms/shared";

export type NoteTagDef = { id: string; label: string; glyph: string; key?: string };

/** Note tags (Ctrl+1…9 for the first nine, like OneNote). */
export const NOTE_TAGS: NoteTagDef[] = [
  { id: "todo", label: "To Do", glyph: "☐", key: "1" },
  { id: "important", label: "Important", glyph: "★", key: "2" },
  { id: "question", label: "Question", glyph: "?", key: "3" },
  { id: "remember", label: "Remember for later", glyph: "▍", key: "4" },
  { id: "definition", label: "Definition", glyph: "▍", key: "5" },
  { id: "idea", label: "Idea", glyph: "💡", key: "6" },
  { id: "critical", label: "Critical", glyph: "‼", key: "7" },
  { id: "contact", label: "Contact", glyph: "👤", key: "8" },
  { id: "phone", label: "Phone number", glyph: "☎", key: "9" },
  { id: "address", label: "Address", glyph: "🏠" },
  { id: "website", label: "Website to visit", glyph: "🌐" },
  { id: "password", label: "Password", glyph: "🔑" },
  { id: "discuss", label: "Discuss with team", glyph: "💬" },
  { id: "schedule", label: "Schedule meeting", glyph: "📅" },
  { id: "callback", label: "Call back", glyph: "📞" },
  { id: "project-a", label: "Project A", glyph: "A" },
  { id: "project-b", label: "Project B", glyph: "B" },
  { id: "book", label: "Book to read", glyph: "📖" },
  { id: "movie", label: "Movie to see", glyph: "🎬" },
  { id: "music", label: "Music to listen to", glyph: "♪" },
  { id: "source", label: "Source for article", glyph: "🔗" },
  { id: "client", label: "Client request", glyph: "🤝" },
];

export const TAG_BY_ID = new Map(NOTE_TAGS.map((t) => [t.id, t]));

export const FONTS = [
  "Calibri, Carlito, sans-serif",
  "Arial, Helvetica, sans-serif",
  "Segoe UI, system-ui, sans-serif",
  "Georgia, serif",
  "Times New Roman, Times, serif",
  "Cambria, Caladea, serif",
  "Verdana, sans-serif",
  "Trebuchet MS, sans-serif",
  "Courier New, monospace",
  "Consolas, ui-monospace, monospace",
  "Comic Sans MS, Comic Neue, cursive",
];

export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];

export const TEXT_COLORS = [
  "#000000", "#404040", "#7f7f7f", "#c00000", "#ff0000", "#ffc000", "#ffff00",
  "#92d050", "#00b050", "#00b0f0", "#0070c0", "#002060", "#7030a0", "#ffffff",
];

export const HIGHLIGHTS = [
  "#ffff00", "#00ff00", "#00ffff", "#ff00ff", "#3399ff", "#ff9900",
  "#ff6666", "#cccccc", "transparent",
];

export const INK_COLORS = [
  "#000000", "#c00000", "#0070c0", "#00b050", "#7030a0", "#ff9900",
  "#ffffff", "#ffff00", "#00ffff", "#ff66cc",
];

export const PAPER_COLORS = [
  { color: "", label: "None" },
  { color: "#ffffff", label: "White" },
  { color: "#fdf6e3", label: "Cream" },
  { color: "#fff4c2", label: "Yellow" },
  { color: "#e3f2fd", label: "Blue" },
  { color: "#e8f5e9", label: "Green" },
  { color: "#fce4ec", label: "Pink" },
  { color: "#ede7f6", label: "Purple" },
  { color: "#f1f1f1", label: "Gray" },
  { color: "#ffe9d6", label: "Peach" },
];

export const SYMBOLS = [
  "→", "←", "↑", "↓", "↔", "⇒", "⇔", "✓", "✗", "•", "…", "—", "–", "°", "±",
  "×", "÷", "≈", "≠", "≤", "≥", "∞", "√", "∑", "∏", "∫", "∂", "∆", "∇", "π",
  "α", "β", "γ", "δ", "ε", "θ", "λ", "μ", "σ", "φ", "ω", "Ω", "€", "£", "¥",
  "©", "®", "™", "§", "¶", "†", "½", "¼", "¾", "²", "³",
];

export const STYLE_OPTIONS: { id: string; label: string; block: string }[] = [
  { id: "h1", label: "Heading 1", block: "H1" },
  { id: "h2", label: "Heading 2", block: "H2" },
  { id: "h3", label: "Heading 3", block: "H3" },
  { id: "h4", label: "Heading 4", block: "H4" },
  { id: "h5", label: "Heading 5", block: "H5" },
  { id: "h6", label: "Heading 6", block: "H6" },
  { id: "p", label: "Normal", block: "DIV" },
  { id: "quote", label: "Quote", block: "BLOCKQUOTE" },
  { id: "code", label: "Code", block: "PRE" },
];

let idSeq = 0;
export function cid(prefix = "c"): string {
  idSeq += 1;
  return `${prefix}_${Date.now().toString(36)}${idSeq.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

function text(x: number, y: number, w: number, html: string): CanvasContainer {
  return { id: cid(), kind: "text", x, y, w, html };
}

export type CanvasTemplate = {
  id: string;
  label: string;
  description: string;
  build: () => CanvasDoc;
};

function withDoc(
  paper: CanvasDoc["paper"],
  containers: CanvasContainer[],
): CanvasDoc {
  return { ...emptyCanvasDoc(), paper, containers };
}

export const CANVAS_TEMPLATES: CanvasTemplate[] = [
  {
    id: "blank",
    label: "Blank",
    description: "Empty page — click anywhere to type",
    build: () => emptyCanvasDoc(),
  },
  {
    id: "college",
    label: "College ruled",
    description: "Lined paper",
    build: () => withDoc({ color: "#ffffff", rule: "college" }, []),
  },
  {
    id: "grid",
    label: "Graph paper",
    description: "Small grid, good for sketches and math",
    build: () => withDoc({ color: "#ffffff", rule: "grid-small" }, []),
  },
  {
    id: "meeting",
    label: "Meeting notes",
    description: "Agenda, attendees, notes, action items",
    build: () =>
      withDoc({ color: "", rule: "none" }, [
        text(48, 40, 360, "<h3>Agenda</h3><ul><li><br></li></ul>"),
        text(460, 40, 300, "<h3>Attendees</h3><ul><li><br></li></ul>"),
        text(48, 220, 712, "<h3>Notes</h3><div><br></div>"),
        text(
          48,
          420,
          712,
          '<h3>Action items</h3><div data-tag="todo"><br></div><div data-tag="todo"><br></div>',
        ),
      ]),
  },
  {
    id: "todo",
    label: "To-do list",
    description: "Checkable tasks by priority",
    build: () =>
      withDoc({ color: "", rule: "none" }, [
        text(48, 40, 340, '<h3>Today</h3><div data-tag="todo"><br></div><div data-tag="todo"><br></div><div data-tag="todo"><br></div>'),
        text(420, 40, 340, '<h3>This week</h3><div data-tag="todo"><br></div><div data-tag="todo"><br></div>'),
        text(48, 280, 340, '<h3>Waiting on</h3><div data-tag="discuss"><br></div>'),
        text(420, 280, 340, '<h3>Someday</h3><div data-tag="idea"><br></div>'),
      ]),
  },
  {
    id: "cornell",
    label: "Cornell notes",
    description: "Cues column, notes column, summary",
    build: () =>
      withDoc({ color: "#ffffff", rule: "college" }, [
        text(32, 40, 200, "<h4>Cues / questions</h4><div><br></div>"),
        text(260, 40, 520, "<h4>Notes</h4><div><br></div>"),
        text(32, 560, 748, "<h4>Summary</h4><div><br></div>"),
      ]),
  },
  {
    id: "lecture",
    label: "Lecture notes",
    description: "Course, topic, key points, homework",
    build: () =>
      withDoc({ color: "", rule: "none" }, [
        text(48, 40, 712, "<div><b>Course:</b> </div><div><b>Topic:</b> </div>"),
        text(48, 130, 712, '<h3>Key points</h3><ul><li><br></li></ul>'),
        text(48, 330, 712, '<h3>Questions</h3><div data-tag="question"><br></div>'),
        text(48, 450, 712, '<h3>Homework</h3><div data-tag="todo"><br></div>'),
      ]),
  },
  {
    id: "project",
    label: "Project overview",
    description: "Goal, scope, milestones, risks",
    build: () =>
      withDoc({ color: "", rule: "none" }, [
        text(48, 40, 712, "<h2>Goal</h2><div><br></div>"),
        text(48, 160, 340, "<h3>In scope</h3><ul><li><br></li></ul>"),
        text(420, 160, 340, "<h3>Out of scope</h3><ul><li><br></li></ul>"),
        text(
          48,
          330,
          712,
          "<h3>Milestones</h3><table><tbody><tr><th>Milestone</th><th>Owner</th><th>Date</th></tr><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table>",
        ),
        text(48, 540, 712, '<h3>Risks</h3><div data-tag="critical"><br></div>'),
      ]),
  },
  {
    id: "journal",
    label: "Daily journal",
    description: "Gratitude, priorities, reflection",
    build: () =>
      withDoc({ color: "#fdf6e3", rule: "wide" }, [
        text(48, 40, 712, "<h3>Grateful for</h3><ul><li><br></li></ul>"),
        text(48, 200, 712, '<h3>Top 3</h3><div data-tag="todo"><br></div><div data-tag="todo"><br></div><div data-tag="todo"><br></div>'),
        text(48, 400, 712, "<h3>Reflection</h3><div><br></div>"),
      ]),
  },
];
