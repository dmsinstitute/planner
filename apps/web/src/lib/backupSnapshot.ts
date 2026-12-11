import type {
  Calendar,
  CalendarEvent,
  Flashcard,
  FlashcardDeck,
  Folder,
  Note,
  PlanningBlock,
  Project,
  Task,
} from "@dms/shared";
import { canvasPlainText } from "@dms/shared";
import { api } from "../api/client";

export type BackupKinds = {
  notes: boolean;
  tasks: boolean;
  events: boolean;
  flashcards: boolean;
};

export const DEFAULT_BACKUP_KINDS: BackupKinds = {
  notes: true,
  tasks: true,
  events: true,
  flashcards: true,
};

export type BackupFile = { path: string; body: string };

export type BackupSnapshot = {
  files: BackupFile[];
  counts: { notes: number; tasks: number; events: number; flashcards: number };
  createdAt: string;
};

const UNSAFE = /[<>:"/\\|?*\u0000-\u001f]/g;

export function safeSegment(raw: string, fallback = "untitled"): string {
  const trimmed = raw.replace(UNSAFE, " ").replace(/\s+/g, " ").trim();
  const noDots = trimmed.replace(/^\.+/, "").replace(/\.+$/, "");
  const cut = (noDots || fallback).slice(0, 80);
  return cut || fallback;
}

function folderSegments(
  folders: Folder[],
  folderId: string | null | undefined,
): string[] {
  if (!folderId) return [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  const seen = new Set<string>();
  let cur = byId.get(folderId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    parts.unshift(safeSegment(cur.name, "folder"));
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return parts;
}

function uniquePath(
  used: Set<string>,
  dir: string[],
  stem: string,
  ext: string,
  idHint?: string,
): string {
  const folder = dir.filter(Boolean).join("/");
  const prefix = folder ? `${folder}/` : "";
  let candidate = `${prefix}${stem}${ext}`;
  if (!used.has(candidate.toLowerCase())) {
    used.add(candidate.toLowerCase());
    return candidate;
  }
  const tagged = idHint ? idHint.slice(0, 8) : "dup";
  candidate = `${prefix}${stem}-${tagged}${ext}`;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${prefix}${stem}-${tagged}-${n}${ext}`;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function yamlValue(value: string | number | boolean | null | undefined): string {
  if (value == null || value === "") return '""';
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (/^[A-Za-z0-9._/-]+$/.test(value)) return value;
  return JSON.stringify(value);
}

function frontmatter(fields: Record<string, string | number | boolean | null | undefined>): string {
  const lines = Object.entries(fields)
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => `${k}: ${yamlValue(v)}`);
  return `---\n${lines.join("\n")}\n---\n\n`;
}

function icsEscape(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function icsStamp(iso: string, allDay: boolean): { value: string; date: boolean } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { value: "19700101T000000Z", date: false };
  }
  if (allDay) {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return { value: `${y}${m}${day}`, date: true };
  }
  return {
    value: d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""),
    date: false,
  };
}

function noteMarkdown(note: Note, folderLabel: string, projectName?: string): string {
  const body =
    note.contentFormat === "excalidraw"
      ? `_Excalidraw board. Scene JSON is in the sibling \`.excalidraw.json\` file._\n`
      : note.contentFormat === "canvas"
        ? `${canvasPlainText(note.content)}\n\n_Canvas page (text extract). Full page incl. ink, images and drawings is in the sibling \`.canvas.json\` file._\n`
      : note.contentFormat === "html"
        ? note.content
        : note.content;
  return (
    frontmatter({
      title: note.title,
      id: note.id,
      format: note.contentFormat,
      folder: folderLabel || null,
      project: projectName ?? null,
      pinned: note.pinned || null,
      updated: note.updatedAt,
    }) + `# ${note.title}\n\n${body.replace(/^\s+/, "")}`
  );
}

function taskMarkdown(task: Task, folderLabel: string, projectName?: string): string {
  return (
    frontmatter({
      title: task.title,
      id: task.id,
      status: task.status,
      priority: task.priority,
      source: task.source,
      folder: folderLabel || null,
      project: projectName ?? null,
      due: task.dueAt,
      updated: task.updatedAt,
    }) +
    `# ${task.title}\n\n` +
    (task.description?.trim() ? `${task.description.trim()}\n` : "")
  );
}

function eventsMarkdown(calName: string, events: CalendarEvent[]): string {
  const lines = [`# ${calName}`, ""];
  for (const ev of events) {
    lines.push(`## ${ev.title}`);
    lines.push(`- When: ${ev.startTime} → ${ev.endTime}${ev.allDay ? " (all day)" : ""}`);
    if (ev.location) lines.push(`- Where: ${ev.location}`);
    if (ev.meetingUrl) lines.push(`- Meeting: ${ev.meetingUrl}`);
    if (ev.description?.trim()) {
      lines.push("");
      lines.push(ev.description.trim());
    }
    lines.push("");
  }
  return lines.join("\n");
}

function eventsIcs(calName: string, events: CalendarEvent[]): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DMS Planner//Backup//EN",
    `X-WR-CALNAME:${icsEscape(calName)}`,
  ];
  for (const ev of events) {
    const start = icsStamp(ev.startTime, ev.allDay);
    const end = icsStamp(ev.endTime, ev.allDay);
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${ev.id}@dms-planner`);
    lines.push(
      start.date ? `DTSTART;VALUE=DATE:${start.value}` : `DTSTART:${start.value}`,
    );
    lines.push(end.date ? `DTEND;VALUE=DATE:${end.value}` : `DTEND:${end.value}`);
    lines.push(`SUMMARY:${icsEscape(ev.title)}`);
    if (ev.description) lines.push(`DESCRIPTION:${icsEscape(ev.description)}`);
    if (ev.location) lines.push(`LOCATION:${icsEscape(ev.location)}`);
    if (ev.meetingUrl) lines.push(`URL:${icsEscape(ev.meetingUrl)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

function flashcardMarkdown(
  deck: FlashcardDeck,
  cards: Flashcard[],
): string {
  const lines = [
    frontmatter({
      deck: deck.name,
      id: deck.id,
      language: deck.language,
      updated: deck.updatedAt,
    }).trimEnd(),
    "",
    `# ${deck.name}`,
    "",
  ];
  for (const card of cards) {
    lines.push(`## ${card.cardType === "cloze" ? "Cloze" : "Card"}`);
    if (card.cardType === "cloze" && card.clozeText) {
      lines.push(card.clozeText);
    } else {
      lines.push(`**Q:** ${card.front}`);
      lines.push("");
      lines.push(`**A:** ${card.back}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function plannerMarkdown(
  blocks: PlanningBlock[],
  tasksById: Map<string, Task>,
): string {
  const lines = ["# Planning blocks", ""];
  for (const b of blocks) {
    const task = tasksById.get(b.taskId);
    lines.push(`- ${b.startTime} → ${b.endTime} — ${task?.title ?? b.taskId}`);
  }
  lines.push("");
  return lines.join("\n");
}

export async function collectBackupSnapshot(
  kinds: Partial<BackupKinds> = {},
): Promise<BackupSnapshot> {
  const include: BackupKinds = { ...DEFAULT_BACKUP_KINDS, ...kinds };
  const createdAt = new Date().toISOString();
  const files: BackupFile[] = [];
  const used = new Set<string>();
  const counts = { notes: 0, tasks: 0, events: 0, flashcards: 0 };

  const settled = async <T>(p: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await p;
    } catch {
      return fallback;
    }
  };

  const foldersP = settled(api.folders.list(), []);
  const projectsP =
    include.notes || include.tasks
      ? settled(api.projects.list(), [])
      : Promise.resolve([]);

  const notesP = include.notes
    ? settled(api.notes.list({ archived: false, fields: "full" }), [] as Note[])
    : Promise.resolve([] as Note[]);
  const tasksP = include.tasks
    ? settled(api.tasks.list(), [] as Task[])
    : Promise.resolve([] as Task[]);
  const calendarsP = include.events
    ? settled(api.calendars.list(), [] as Calendar[])
    : Promise.resolve([] as Calendar[]);
  const eventsP = include.events
    ? settled(api.events.list(), [] as CalendarEvent[])
    : Promise.resolve([] as CalendarEvent[]);
  const blocksP = include.events
    ? settled(api.planningBlocks.list(), [] as PlanningBlock[])
    : Promise.resolve([] as PlanningBlock[]);
  const decksP = include.flashcards
    ? settled(api.flashcards.listDecks(), [] as FlashcardDeck[])
    : Promise.resolve([] as FlashcardDeck[]);
  const cardsP = include.flashcards
    ? settled(api.flashcards.listCards(), [] as Flashcard[])
    : Promise.resolve([] as Flashcard[]);

  const [folders, projects, notes, tasks, calendars, events, blocks, decks, cards] =
    await Promise.all([
      foldersP,
      projectsP,
      notesP,
      tasksP,
      calendarsP,
      eventsP,
      blocksP,
      decksP,
      cardsP,
    ]);

  const projectName = (id: string | null | undefined) =>
    id ? projects.find((p) => p.id === id)?.name : undefined;

  if (include.notes) {
    for (const note of notes) {
      const dir = ["Notes", ...folderSegments(folders, note.folderId)];
      const stem = safeSegment(note.title, "note");
      const mdPath = uniquePath(used, dir, stem, ".md", note.id);
      const folderLabel = folderSegments(folders, note.folderId).join(" / ");
      files.push({
        path: mdPath,
        body: noteMarkdown(note, folderLabel, projectName(note.projectId)),
      });
      if (note.contentFormat === "excalidraw" && note.content) {
        const jsonPath = uniquePath(used, dir, stem, ".excalidraw.json", note.id);
        files.push({ path: jsonPath, body: note.content });
      }
      if (note.contentFormat === "canvas" && note.content) {
        const jsonPath = uniquePath(used, dir, stem, ".canvas.json", note.id);
        files.push({ path: jsonPath, body: note.content });
      }
      counts.notes += 1;
    }
  }

  if (include.tasks) {
    const tasksByFolder = new Map<string, Task[]>();
    for (const task of tasks) {
      const key = task.folderId ?? "";
      const list = tasksByFolder.get(key) ?? [];
      list.push(task);
      tasksByFolder.set(key, list);
    }
    for (const [folderId, list] of tasksByFolder) {
      const dir = ["Tasks", ...folderSegments(folders, folderId || null)];
      const label = folderSegments(folders, folderId || null).join(" / ") || "Inbox";
      const parts = [
        frontmatter({ folder: label, count: list.length }),
        `# ${label}`,
        "",
      ];
      for (const task of list) {
        parts.push(taskMarkdown(task, label, projectName(task.projectId)));
        parts.push("");
      }
      files.push({
        path: uniquePath(used, dir, "tasks", ".md"),
        body: parts.join("\n"),
      });
      counts.tasks += list.length;
    }
  }

  if (include.events) {
    const calById = new Map(calendars.map((c) => [c.id, c]));
    const byCal = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const list = byCal.get(ev.calendarId) ?? [];
      list.push(ev);
      byCal.set(ev.calendarId, list);
    }
    for (const [calId, list] of byCal) {
      const cal = calById.get(calId);
      const name = cal?.name ?? "Calendar";
      const dir = ["Calendar", safeSegment(name, "calendar")];
      files.push({
        path: uniquePath(used, dir, "events", ".md", calId),
        body: eventsMarkdown(name, list),
      });
      files.push({
        path: uniquePath(used, dir, "events", ".ics", calId),
        body: eventsIcs(name, list),
      });
      counts.events += list.length;
    }
    if (blocks.length > 0) {
      const tasksById = new Map(tasks.map((t) => [t.id, t]));
      // If tasks weren't requested, fetch titles for block labels.
      if (!include.tasks && blocks.some((b) => !tasksById.has(b.taskId))) {
        const extra = await settled(api.tasks.list(), [] as Task[]);
        for (const t of extra) tasksById.set(t.id, t);
      }
      files.push({
        path: uniquePath(used, ["Planner"], "blocks", ".md"),
        body: plannerMarkdown(blocks, tasksById),
      });
    }
  }

  if (include.flashcards) {
    const byDeck = new Map<string, Flashcard[]>();
    for (const card of cards) {
      const list = byDeck.get(card.deckId) ?? [];
      list.push(card);
      byDeck.set(card.deckId, list);
    }
    for (const deck of decks) {
      const deckCards = byDeck.get(deck.id) ?? [];
      files.push({
        path: uniquePath(
          used,
          ["Flashcards"],
          safeSegment(deck.name, "deck"),
          ".md",
          deck.id,
        ),
        body: flashcardMarkdown(deck, deckCards),
      });
      counts.flashcards += deckCards.length;
    }
  }

  files.unshift({
    path: "README.md",
    body: [
      "# DMS Planner backup",
      "",
      `Exported ${createdAt}.`,
      "",
      `- Notes: ${counts.notes}`,
      `- Tasks: ${counts.tasks}`,
      `- Calendar events: ${counts.events}`,
      `- Flashcards: ${counts.flashcards}`,
      "",
      "Notes keep notebook/folder paths. Boards include a `.excalidraw.json` sibling.",
      "",
    ].join("\n"),
  });

  return { files, counts, createdAt };
}

export function backupZipName(prefix: string, createdAt: string): string {
  const day = createdAt.slice(0, 10);
  return `${prefix}-${day}.zip`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
