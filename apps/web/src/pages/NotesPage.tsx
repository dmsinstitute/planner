import {
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Folder, Note, NoteLink, NoteTag, Project, Task, UpdateNoteInput } from "@dms/shared";
import { emptyCanvasDoc } from "@dms/shared";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import FolderTree from "../components/FolderTree";
import { NoteKindIcon } from "../components/NoteKindIcon";
import KnowledgeSlashMenu, {
  detectSlashTrigger,
  replaceSlashRange,
  type SlashAction,
} from "../components/KnowledgeSlashMenu";
import {
  applyMdSnippet,
  listWikiLinks,
  renderMarkdownPreview,
  type MdSnippet,
} from "../lib/markdown";
import { EMPTY_EXCALIDRAW_SCENE } from "../lib/excalidrawScene";
import { NOTE_DRAG_MIME } from "../lib/folderTree";
import {
  backupZipName,
  collectBackupSnapshot,
  downloadBlob,
} from "../lib/backupSnapshot";
import { zipStore } from "../lib/zipStore";
import { useModules } from "../lib/modules";
import { useFormFactor, usePhoneUi } from "../hooks/useCompactUi";
import { useMaxFolderDepth } from "../hooks/useSettings";
import { usePersistedCollapse } from "../hooks/usePersistedCollapse";
import {
  useCreateFolderMutation,
  useFoldersQuery,
  useRemoveFolderMutation,
  useUpdateFolderMutation,
} from "../hooks/useFolders";
import {
  useNoteMutations,
  useNoteQuery,
  useNotesQuery,
  useNoteTagsQuery,
} from "../hooks/useNotes";
import PanelCollapseButton from "../components/PanelCollapseButton";
import { VirtualNoteList } from "../components/VirtualNoteList";

const ExcalidrawPad = lazy(() => import("../components/ExcalidrawPad"));
const CanvasPage = lazy(() => import("../components/canvas/CanvasPage"));

function prefetchCanvasPage() {
  void import("../components/canvas/CanvasPage");
}

type NoteKind = "markdown" | "excalidraw" | "canvas";

const EXCALIDRAW_FENCE = `\n\`\`\`excalidraw\n${JSON.stringify(EMPTY_EXCALIDRAW_SCENE)}\n\`\`\`\n`;
const MakeFlashcardDialog = lazy(() => import("../components/MakeFlashcardDialog"));
const SpeakButton = lazy(() => import("../components/SpeakButton"));

function prefetchExcalidrawPad() {
  void import("../components/ExcalidrawPad");
}

function EmbeddedExcalidrawBlock({
  noteId,
  index,
  content,
  onChange,
}: {
  noteId: string;
  index: number;
  content: string;
  onChange: (serialized: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div className={`embedded-excalidraw${editing ? " is-editing" : ""}`}>
      <Suspense fallback={<div className="empty">Loading drawing…</div>}>
        <ExcalidrawPad
          noteId={`${noteId}-embedded-${index}`}
          content={content}
          readOnly={!editing}
          onSceneChange={onChange}
        />
      </Suspense>
      {editing ? (
        <button
          className="btn secondary embedded-excalidraw-done"
          type="button"
          onClick={() => setEditing(false)}
        >
          Done
        </button>
      ) : (
        <button
          className="embedded-excalidraw-open"
          type="button"
          onClick={() => setEditing(true)}
        >
          Click to edit drawing
        </button>
      )}
    </div>
  );
}

function replaceExcalidrawFence(
  markdown: string,
  targetIndex: number,
  sceneJson: string,
): string {
  let index = 0;
  return markdown.replace(
    /```excalidraw\s*\n[\s\S]*?\n```/gi,
    (fence) =>
      index++ === targetIndex
        ? `\`\`\`excalidraw\n${sceneJson}\n\`\`\``
        : fence,
  );
}

function isTouchClient(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.dataset.touch === "1"
  );
}

function markdownSaveDebounceMs(): number {
  return isTouchClient() ? 1200 : 800;
}

const PAGE_COLORS = [
  "",
  "#F4E8C8",
  "#D9E8DF",
  "#D6E4F0",
  "#F0D6D6",
  "#E8E0F0",
] as const;

type NoteTemplateId = "blank" | "meeting" | "daily";

const MEETING_TEMPLATE = [
  "## Agenda",
  "- ",
  "",
  "## Attendees",
  "- ",
  "",
  "## Notes",
  "",
  "",
  "## Action items",
  "- [ ] ",
  "",
].join("\n");

function dailyTemplateContent(): string {
  return [
    `# ${new Date().toLocaleDateString(undefined, {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    })}`,
    "",
    "## Priorities",
    "- [ ] ",
    "- [ ] ",
    "- [ ] ",
    "",
    "## Notes",
    "",
    "",
  ].join("\n");
}

const NOTE_TEMPLATES: {
  id: NoteTemplateId;
  label: string;
  title: string;
}[] = [
  { id: "blank", label: "Blank", title: "Untitled page" },
  { id: "meeting", label: "Meeting", title: "Meeting notes" },
  { id: "daily", label: "Daily", title: "Daily note" },
];

function templateContent(id: NoteTemplateId): string {
  if (id === "meeting") return MEETING_TEMPLATE;
  if (id === "daily") return dailyTemplateContent();
  return "";
}

/** Local markdown snippets — never collide with /define|/link|/see|/map|/card. */
const LOCAL_SLASH_SNIPPETS: Record<string, string> = {
  h1: "# Heading\n",
  h2: "## Heading\n",
  h3: "### Heading\n",
  todo: "- [ ] ",
  meeting: MEETING_TEMPLATE,
  math: "$x$",
  eq: "$$\n\n$$\n",
  draw: EXCALIDRAW_FENCE,
  excalidraw: EXCALIDRAW_FENCE,
};

const KNOWLEDGE_SLASH_CMDS = new Set([
  "define",
  "link",
  "see",
  "map",
  "card",
]);

const MD_TOOLBAR: { label: string; title: string; snip: MdSnippet }[] = [
  { label: "H1", title: "Heading 1", snip: { kind: "linePrefix", prefix: "# " } },
  { label: "H2", title: "Heading 2", snip: { kind: "linePrefix", prefix: "## " } },
  { label: "H3", title: "Heading 3", snip: { kind: "linePrefix", prefix: "### " } },
  { label: "B", title: "Bold", snip: { kind: "wrap", before: "**", after: "**" } },
  { label: "I", title: "Italic", snip: { kind: "wrap", before: "*", after: "*" } },
  { label: "•", title: "Bullet list", snip: { kind: "linePrefix", prefix: "- " } },
  { label: "1.", title: "Numbered list", snip: { kind: "linePrefix", prefix: "1. " } },
  {
    label: "[ ]",
    title: "Checkbox",
    snip: { kind: "linePrefix", prefix: "- [ ] " },
  },
  {
    label: "Link",
    title: "Link",
    snip: { kind: "wrap", before: "[", after: "](url)" },
  },
  { label: "`", title: "Inline code", snip: { kind: "wrap", before: "`", after: "`" } },
  {
    label: "```",
    title: "Code fence",
    snip: { kind: "wrap", before: "```\n", after: "\n```" },
  },
  {
    label: "[[]]",
    title: "Wiki link",
    snip: { kind: "wrap", before: "[[", after: "]]" },
  },
  {
    label: "$",
    title: "Inline math (TeX)",
    snip: { kind: "wrap", before: "$", after: "$" },
  },
  {
    label: "$$",
    title: "Display math (TeX)",
    snip: { kind: "wrap", before: "$$\n", after: "\n$$" },
  },
];

function folderBreadcrumb(folders: Folder[], folderId: string | null): string {
  if (!folderId) return "All notes";
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let cur: Folder | undefined = byId.get(folderId);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    parts.unshift(cur.name);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return parts.join(" / ") || "All notes";
}

function contentSnippet(content: string, q: string, max = 88): string | null {
  if (!q.trim() || !content) return null;
  const needle = q.trim().toLowerCase();
  const lower = content.toLowerCase();
  const idx = lower.indexOf(needle);
  if (idx < 0) return null;
  const start = Math.max(0, idx - 24);
  const end = Math.min(content.length, idx + needle.length + 48);
  let slice = content.slice(start, end).replace(/\s+/g, " ").trim();
  if (start > 0) slice = `…${slice}`;
  if (end < content.length) slice = `${slice}…`;
  return slice.slice(0, max);
}

function downloadMarkdown(title: string, content: string) {
  const safe = (title || "note").replace(/[^\w\- ]+/g, "").trim() || "note";
  const blob = new Blob([`# ${title}\n\n${content}`], {
    type: "text/markdown;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safe}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function parseLocalSlash(query: string): string | null {
  const raw = query.replace(/^\//, "").trim().toLowerCase();
  if (!raw) return null;
  const cmd = raw.split(/\s+/)[0] ?? "";
  if (KNOWLEDGE_SLASH_CMDS.has(cmd)) return null;
  if (cmd in LOCAL_SLASH_SNIPPETS) return cmd;
  return null;
}

export default function NotesPage() {
  const { noteId } = useParams<{ noteId?: string }>();
  const navigate = useNavigate();
  const { isEnabled } = useModules();
  const phone = usePhoneUi();
  const formFactor = useFormFactor();
  const noteDragEnabled = !phone && formFactor !== "tablet";
  const projectsOn = isEnabled("projects");
  const maxFolderDepth = useMaxFolderDepth();

  const [folderId, setFolderId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState<string>("");
  const [newPageTitle, setNewPageTitle] = useState("");
  const [templateId, setTemplateId] = useState<NoteTemplateId>("blank");
  const [foldersCollapsed, setFoldersCollapsed] = usePersistedCollapse(
    "dms-notes-folders-collapsed",
  );
  const [pagesCollapsed, setPagesCollapsed] = usePersistedCollapse(
    "dms-notes-pages-collapsed",
  );
  const [phoneFoldersOpen, setPhoneFoldersOpen] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [allDropActive, setAllDropActive] = useState(false);
  const noteDragMovedRef = useRef(false);

  const mutations = useNoteMutations();
  const foldersQuery = useFoldersQuery("note");
  // Learn canvases are notes filed in "learn" folders — they belong to Learn, not Notes.
  const learnFoldersQuery = useFoldersQuery("learn");
  const learnFolderIds = useMemo(
    () => new Set((learnFoldersQuery.data ?? []).map((f) => f.id)),
    [learnFoldersQuery.data],
  );
  const tagsQuery = useNoteTagsQuery();
  const createFolder = useCreateFolderMutation();
  const updateFolder = useUpdateFolderMutation();
  const removeFolder = useRemoveFolderMutation();
  const folders = foldersQuery.data ?? [];
  const allTags = tagsQuery.data ?? [];

  const openNoteQ = useNoteQuery(noteId);
  const openNote = openNoteQ.data?.note ?? null;
  const awaitingFolderScope = Boolean(noteId) && !openNote && openNoteQ.isPending;
  const listFolderId = openNote ? openNote.folderId : folderId;

  const notesQ = useNotesQuery(
    {
      folderId: listFolderId ?? undefined,
      q: q || undefined,
      archived: showArchived ? true : false,
      pinned: pinnedOnly || undefined,
      tagId: tagFilter || undefined,
      includeDescendants: false,
    },
    { enabled: !awaitingFolderScope },
  );
  const pages = useMemo(() => {
    const rows = (notesQ.data ?? []).filter(
      (n) => !n.folderId || !learnFolderIds.has(n.folderId),
    );
    if (pinnedOnly || tagFilter || q) return rows;
    if (!listFolderId) return rows;
    return rows.filter((n) => n.folderId === listFolderId);
  }, [notesQ.data, listFolderId, pinnedOnly, tagFilter, q, learnFolderIds]);
  const listLoading = awaitingFolderScope || notesQ.isPending;

  useEffect(() => {
    if (!openNote) return;
    setFolderId(openNote.folderId ?? null);
  }, [openNote?.id, openNote?.folderId]);

  async function createPage(e: FormEvent | null, kind: NoteKind) {
    e?.preventDefault();
    const tpl =
      kind === "markdown"
        ? NOTE_TEMPLATES.find((t) => t.id === templateId) ?? NOTE_TEMPLATES[0]!
        : null;
    const title =
      newPageTitle.trim() ||
      (kind === "excalidraw"
        ? "Untitled board"
        : kind === "canvas"
          ? "Untitled page"
          : (tpl?.title ?? "Untitled page"));
    const n = await mutations.createNote.mutateAsync({
      title,
      folderId: listFolderId,
      contentFormat: kind,
      content:
        kind === "excalidraw"
          ? JSON.stringify(EMPTY_EXCALIDRAW_SCENE)
          : kind === "canvas"
            ? JSON.stringify(emptyCanvasDoc())
            : templateContent(templateId),
    });
    setNewPageTitle("");
    setTemplateId("blank");
    navigate(`/notes/${n.id}`);
  }

  async function onCreateFolder(parentId: string | null) {
    const name = prompt(parentId ? "Section name" : "Notebook name");
    if (!name?.trim()) return;
    try {
      await createFolder.mutateAsync({
        name: name.trim(),
        parentId: parentId ?? undefined,
        kind: "note",
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not create folder");
    }
  }

  async function exportAllNotes() {
    if (exportingAll) return;
    setExportingAll(true);
    try {
      const snap = await collectBackupSnapshot({
        notes: true,
        tasks: false,
        events: false,
        flashcards: false,
      });
      downloadBlob(
        zipStore(snap.files),
        backupZipName("dms-notes", snap.createdAt),
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not export notes");
    } finally {
      setExportingAll(false);
    }
  }

  async function onRenameFolder(folder: Folder) {
    const name = prompt("Rename notebook", folder.name);
    if (!name?.trim() || name.trim() === folder.name) return;
    try {
      await updateFolder.mutateAsync({
        id: folder.id,
        body: { name: name.trim() },
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not rename folder");
    }
  }

  async function onDeleteFolder(folder: Folder) {
    const ok = confirm(
      `Delete “${folder.name}” and all sections?\nNotes in those folders will be unassigned (not deleted).`,
    );
    if (!ok) return;
    try {
      await removeFolder.mutateAsync(folder.id);
      const deletedIds = new Set<string>();
      const stack = [folder.id];
      while (stack.length) {
        const id = stack.pop()!;
        deletedIds.add(id);
        for (const f of folders) {
          if (f.parentId === id) stack.push(f.id);
        }
      }
      if (folderId && deletedIds.has(folderId)) setFolderId(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not delete folder");
    }
  }

  async function onMoveFolder(folder: Folder, parentId: string | null) {
    try {
      await updateFolder.mutateAsync({
        id: folder.id,
        body: { parentId },
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not move folder");
    }
  }

  async function moveNoteToFolder(id: string, destFolderId: string | null) {
    const current =
      pages.find((n) => n.id === id)?.folderId ??
      openNoteQ.data?.note?.folderId ??
      null;
    if ((current ?? null) === destFolderId) return;
    try {
      await mutations.updateNote.mutateAsync({
        id,
        body: { folderId: destFolderId },
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not move page");
    }
  }

  /** Persist a page order (OneNote-style manual ordering) as sortOrder steps of 10. */
  async function applyPageOrder(ordered: Note[]) {
    for (let i = 0; i < ordered.length; i++) {
      const n = ordered[i]!;
      if (n.sortOrder !== i * 10) {
        await mutations.updateNote.mutateAsync({ id: n.id, body: { sortOrder: i * 10 } });
      }
    }
  }

  /** A page plus the subpages directly under it (higher pageLevel, contiguous). */
  function pageBlock(list: Note[], idx: number): number {
    const level = list[idx]?.pageLevel ?? 0;
    let end = idx + 1;
    while (end < list.length && (list[end]!.pageLevel ?? 0) > level) end++;
    return end;
  }

  async function movePage(id: string, dir: -1 | 1) {
    const list = pages.filter((n) => !n.pinned);
    const idx = list.findIndex((n) => n.id === id);
    if (idx < 0) return;
    const end = pageBlock(list, idx);
    const block = list.slice(idx, end);
    const rest = [...list.slice(0, idx), ...list.slice(end)];
    let at = idx;
    if (dir < 0) {
      if (idx === 0) return;
      // jump over the previous page's whole block
      let prev = idx - 1;
      const level = list[idx]!.pageLevel ?? 0;
      while (prev > 0 && (list[prev]!.pageLevel ?? 0) > level) prev--;
      at = prev;
    } else {
      if (end >= list.length) return;
      at = idx + (pageBlock(list, end) - end);
    }
    rest.splice(at, 0, ...block);
    try {
      await applyPageOrder(rest);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not reorder pages");
    }
  }

  async function indentPage(id: string, delta: -1 | 1) {
    const list = pages.filter((n) => !n.pinned);
    const idx = list.findIndex((n) => n.id === id);
    const n = list[idx];
    if (!n) return;
    const cur = n.pageLevel ?? 0;
    const prevLevel = idx > 0 ? (list[idx - 1]!.pageLevel ?? 0) : -1;
    const next = Math.max(0, Math.min(2, cur + delta, prevLevel + 1));
    if (next === cur) return;
    try {
      await applyPageOrder(list);
      await mutations.updateNote.mutateAsync({ id, body: { pageLevel: next } });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not change page level");
    }
  }

  async function addSubpage(parent: Note) {
    const list = pages.filter((n) => !n.pinned);
    const idx = list.findIndex((n) => n.id === parent.id);
    const level = Math.min(2, (parent.pageLevel ?? 0) + 1);
    try {
      const created = await mutations.createNote.mutateAsync({
        title: "Untitled page",
        folderId: parent.folderId,
        contentFormat: parent.contentFormat === "canvas" ? "canvas" : "markdown",
        content: parent.contentFormat === "canvas" ? JSON.stringify(emptyCanvasDoc()) : "",
        pageLevel: level,
      });
      if (idx >= 0) {
        const end = pageBlock(list, idx);
        const ordered = [...list];
        ordered.splice(end, 0, created);
        await applyPageOrder(ordered);
      }
      navigate(`/notes/${created.id}`);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not add subpage");
    }
  }

  function isNoteDragEvent(e: DragEvent) {
    return (
      e.dataTransfer.types.includes(NOTE_DRAG_MIME) ||
      e.dataTransfer.types.includes("text/plain") ||
      Boolean(draggingNoteId)
    );
  }

  function onNoteDragStart(e: DragEvent, note: Note) {
    noteDragMovedRef.current = false;
    e.dataTransfer.setData(NOTE_DRAG_MIME, note.id);
    e.dataTransfer.setData("text/plain", note.id);
    e.dataTransfer.effectAllowed = "move";
    setDraggingNoteId(note.id);
  }

  function onNoteDrag() {
    noteDragMovedRef.current = true;
  }

  function onNoteDragEnd() {
    setDraggingNoteId(null);
    setAllDropActive(false);
  }

  async function onReorderFolders(
    updates: { id: string; sortOrder: number }[],
  ) {
    try {
      // Sequential so optimistic cache patches don't race.
      for (const u of updates) {
        await updateFolder.mutateAsync({
          id: u.id,
          body: { sortOrder: u.sortOrder },
        });
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not reorder folders");
    }
  }

  const crumb = folderBreadcrumb(folders, listFolderId);
  const error = foldersQuery.error ?? notesQ.error ?? openNoteQ.error;
  const openIsBoard =
    openNoteQ.data?.note?.contentFormat === "excalidraw" ||
    openNoteQ.data?.note?.contentFormat === "canvas";

  const workspaceClass = [
    "notes-workspace",
    phone ? "notes-phone" : "",
    phone && noteId ? "notes-phone-editing" : "",
    !phone && foldersCollapsed ? "folders-collapsed" : "",
    !phone && pagesCollapsed ? "pages-collapsed" : "",
    noteId ? "has-open-note" : "",
    openIsBoard ? "board-open" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={workspaceClass}>
      <div
        className={
          !phone && foldersCollapsed
            ? "notes-rail notes-panel-collapsed"
            : phone && !phoneFoldersOpen
              ? "notes-rail notes-phone-folders-collapsed"
              : "notes-rail"
        }
      >
        {!phone && foldersCollapsed ? (
          <PanelCollapseButton
            collapsed
            onToggle={() => setFoldersCollapsed(false)}
            labelCollapse="Collapse notebooks"
            labelExpand="Expand notebooks"
            className="panel-collapse-btn--rail"
          />
        ) : (
          <>
            <div className="notes-rail-head">
              <div className="notes-panel-title-row">
                <h1>Notes</h1>
                {phone ? (
                  <button
                    type="button"
                    className="btn ghost notes-phone-folders-toggle"
                    onClick={() => setPhoneFoldersOpen((v) => !v)}
                  >
                    {phoneFoldersOpen ? "Hide" : "Notebooks"}
                  </button>
                ) : (
                  <PanelCollapseButton
                    collapsed={false}
                    onToggle={() => setFoldersCollapsed(true)}
                    labelCollapse="Collapse notebooks"
                    labelExpand="Expand notebooks"
                  />
                )}
              </div>
              {!phone && <p>Notebooks · pages · boards</p>}
            </div>

            {(phone ? phoneFoldersOpen : true) && (
              <>
            <button
              type="button"
              className={
                [
                  listFolderId === null && !pinnedOnly
                    ? "notes-all-btn active"
                    : "notes-all-btn",
                  allDropActive ? "drop-target" : "",
                ]
                  .filter(Boolean)
                  .join(" ")
              }
              onClick={() => {
                setFolderId(null);
                setPinnedOnly(false);
                if (noteId) navigate("/notes");
                if (phone) setPhoneFoldersOpen(false);
              }}
              onDragOver={(e) => {
                if (!isNoteDragEvent(e)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setAllDropActive(true);
              }}
              onDragLeave={() => setAllDropActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setAllDropActive(false);
                const id =
                  e.dataTransfer.getData(NOTE_DRAG_MIME) ||
                  e.dataTransfer.getData("text/plain");
                if (id) void moveNoteToFolder(id, null);
              }}
            >
              All notes
            </button>

            <button
              type="button"
              className={
                pinnedOnly ? "notes-all-btn active" : "notes-all-btn"
              }
              onClick={() => {
                setPinnedOnly((v) => !v);
                if (noteId) navigate("/notes");
              }}
            >
              Pinned
            </button>

            <div className="section-label">Notebooks</div>
            {!noteDragEnabled ? null : (
              <p className="folder-drop-hint">
                Drag a page or board onto a notebook (or All notes) to move it.
              </p>
            )}
            <FolderTree
              folders={folders}
              selectedId={listFolderId}
              maxFolderDepth={maxFolderDepth}
              expandStorageKey="dms-note-folder-expand"
              emptyLabel="No notebooks yet — create one to organize pages"
              onSelect={(id) => {
                setFolderId(id);
                setPinnedOnly(false);
                if (noteId) navigate("/notes");
              }}
              onCreate={(parentId) => void onCreateFolder(parentId)}
              onRename={(f) => void onRenameFolder(f)}
              onDelete={(f) => void onDeleteFolder(f)}
              onMove={(f, parentId) => void onMoveFolder(f, parentId)}
              onReorder={(updates) => void onReorderFolders(updates)}
              onDropNote={(id, destFolderId) =>
                void moveNoteToFolder(id, destFolderId)
              }
            />

            {allTags.length > 0 && (
              <>
                <div className="section-label">Tags</div>
                <div className="notes-tag-filter">
                  <button
                    type="button"
                    className={
                      !tagFilter
                        ? "notes-tag-chip active"
                        : "notes-tag-chip"
                    }
                    onClick={() => setTagFilter("")}
                  >
                    All tags
                  </button>
                  {allTags.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={
                        tagFilter === t.id
                          ? "notes-tag-chip active"
                          : "notes-tag-chip"
                      }
                      style={
                        t.color
                          ? ({ "--tag-color": t.color } as CSSProperties)
                          : undefined
                      }
                      onClick={() =>
                        setTagFilter((cur) => (cur === t.id ? "" : t.id))
                      }
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              </>
            )}

            <label className="notes-archive-toggle">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              Show archived pages
            </label>
            <button
              type="button"
              className="notes-all-btn"
              disabled={exportingAll}
              onClick={() => void exportAllNotes()}
            >
              {exportingAll ? "Preparing zip…" : "Download all as .md"}
            </button>
              </>
            )}
          </>
        )}
      </div>

      <div
        className={
          !phone && pagesCollapsed
            ? "notes-pages notes-panel-collapsed"
            : "notes-pages"
        }
      >
        {!phone && pagesCollapsed ? (
          <PanelCollapseButton
            collapsed
            onToggle={() => setPagesCollapsed(false)}
            labelCollapse="Collapse pages"
            labelExpand="Expand pages"
            className="panel-collapse-btn--rail"
          />
        ) : (
          <>
            <div className="notes-pages-head">
              <div>
                <div className="crumb">{crumb}</div>
                <div className="notes-panel-title-row">
                  <h2>{pinnedOnly ? "Pinned" : "Pages"}</h2>
                  {!phone && (
                    <PanelCollapseButton
                      collapsed={false}
                      onToggle={() => setPagesCollapsed(true)}
                      labelCollapse="Collapse pages"
                      labelExpand="Expand pages"
                    />
                  )}
                </div>
              </div>
            </div>

            <form
              className="notes-create-page"
              onSubmit={(e) => void createPage(e, "markdown")}
            >
              <input
                className="input"
                placeholder="Title for a new page…"
                value={newPageTitle}
                onChange={(e) => setNewPageTitle(e.target.value)}
              />
              <div className="notes-template-picker" role="group" aria-label="Page template">
                {NOTE_TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={
                      templateId === t.id
                        ? "notes-template-btn active"
                        : "notes-template-btn"
                    }
                    onClick={() => setTemplateId(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="notes-create-actions">
                <button className="btn" type="submit">
                  New page
                </button>
                <button
                  className="btn secondary"
                  type="button"
                  title="Create an Excalidraw whiteboard"
                  onMouseEnter={prefetchExcalidrawPad}
                  onFocus={prefetchExcalidrawPad}
                  onPointerDown={prefetchExcalidrawPad}
                  onClick={() => void createPage(null, "excalidraw")}
                >
                  New board
                </button>
                <button
                  className="btn secondary"
                  type="button"
                  title="Create a OneNote-style canvas page: click anywhere to type, ink, tags, media"
                  onMouseEnter={prefetchCanvasPage}
                  onFocus={prefetchCanvasPage}
                  onPointerDown={prefetchCanvasPage}
                  onClick={() => void createPage(null, "canvas")}
                >
                  New canvas
                </button>
              </div>
            </form>

            <input
              className="input search-field"
              placeholder="Search title & content…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />

            {error && (
              <p className="settings-field-error">
                {error instanceof Error ? error.message : "Failed to load"}
              </p>
            )}

            {listLoading ? (
              <div className="notes-list-loading" role="status" aria-live="polite">
                <span className="notes-list-spinner" aria-hidden />
                <span>Loading pages…</span>
              </div>
            ) : pages.length === 0 ? (
              <div className="empty notes-empty">
                {pinnedOnly ? (
                  <>
                    <strong>No pinned pages</strong>
                    <p>Pin a page from the editor to keep it here.</p>
                  </>
                ) : listFolderId ? (
                  <>
                    <strong>Empty notebook</strong>
                    <p>
                      Create a Markdown page or an Excalidraw board in this
                      notebook.
                    </p>
                  </>
                ) : tagFilter ? (
                  <>
                    <strong>No pages with this tag</strong>
                    <p>Clear the tag filter or tag some pages.</p>
                  </>
                ) : (
                  <>
                    <strong>Start writing</strong>
                    <p>
                      Pick a template, then New page — New canvas for a
                      OneNote-style freeform page, or New board for an
                      Excalidraw whiteboard.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <VirtualNoteList
                notes={pages}
                renderRow={(n) => {
                  const snippet = q ? contentSnippet(n.content, q) : null;
                  const isBoard = n.contentFormat === "excalidraw";
                  const isCanvas = n.contentFormat === "canvas";
                  const level = n.pageLevel ?? 0;
                  return (
                    <div
                      key={n.id}
                      className={[
                        "notes-page-row",
                        n.id === noteId ? "active" : "",
                        draggingNoteId === n.id ? "is-dragging" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={
                        {
                          ...(n.color ? { "--page-tint": n.color } : {}),
                          ...(level ? { paddingLeft: `${10 + level * 18}px` } : {}),
                        } as CSSProperties
                      }
                      data-level={level || undefined}
                      draggable={noteDragEnabled}
                      role="button"
                      tabIndex={0}
                      title={
                        noteDragEnabled
                          ? "Drag onto a notebook in the sidebar to move"
                          : undefined
                      }
                      onDragStart={(e) => onNoteDragStart(e, n)}
                      onDrag={onNoteDrag}
                      onDragEnd={onNoteDragEnd}
                      onMouseEnter={() => {
                        if (isBoard) prefetchExcalidrawPad();
                        if (isCanvas) prefetchCanvasPage();
                      }}
                      onFocus={() => {
                        if (isBoard) prefetchExcalidrawPad();
                        if (isCanvas) prefetchCanvasPage();
                      }}
                      onPointerDown={() => {
                        if (isBoard) prefetchExcalidrawPad();
                        if (isCanvas) prefetchCanvasPage();
                      }}
                      onClick={() => {
                        if (noteDragMovedRef.current) {
                          noteDragMovedRef.current = false;
                          return;
                        }
                        navigate(`/notes/${n.id}`);
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        navigate(`/notes/${n.id}`);
                      }}
                    >
                      <div className="notes-page-row-main">
                        <div className="notes-page-title">
                          {n.pinned ? (
                            <span className="notes-pin" aria-label="Pinned" />
                          ) : null}
                          <span className="notes-page-title-text">{n.title}</span>
                          <span
                            className="notes-type-glyph"
                            title={
                              isCanvas
                                ? "Canvas page"
                                : isBoard
                                  ? "Excalidraw board"
                                  : "Text page"
                            }
                          >
                            <NoteKindIcon board={isBoard} canvas={isCanvas} size={15} />
                          </span>
                        </div>
                        {snippet ? (
                          <div className="notes-page-snippet">{snippet}</div>
                        ) : (
                          <div className="entity-meta">
                            {isBoard ? "Board · " : isCanvas ? "Canvas · " : ""}
                            {new Date(n.updatedAt).toLocaleString()}
                          </div>
                        )}
                      </div>
                      {noteDragEnabled ? null : (
                        <select
                          className="select notes-page-move"
                          aria-label="Move to notebook"
                          value={n.folderId ?? ""}
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            e.stopPropagation();
                            void moveNoteToFolder(
                              n.id,
                              e.target.value || null,
                            );
                          }}
                        >
                          <option value="">All notes</option>
                          {folders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {folderBreadcrumb(folders, f.id)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                }}
              />
            )}
          </>
        )}
      </div>

      <div className="notes-editor-pane">
        {noteId ? (
          <NotePageEditor
            noteId={noteId}
            projectsOn={projectsOn}
            folders={folders}
            allTags={allTags}
            phone={phone}
            onDeleted={() => navigate("/notes")}
            onBack={() => navigate("/notes")}
            onMovePage={(id, dir) => void movePage(id, dir)}
            onIndentPage={(id, d) => void indentPage(id, d)}
            onAddSubpage={(n) => void addSubpage(n)}
          />
        ) : (
          <div className="notes-editor-empty">
            <h2>Select a page</h2>
            <p>
              Notebooks on the left organize pages. Create a Markdown page, a
              OneNote-style canvas page, or an Excalidraw board. TeX: <kbd>$x$</kbd> inline, <kbd>$$…$$</kbd> display.
              With Knowledge Graph enabled, type{" "}
              <kbd>/</kbd> in a page to define terms — or try{" "}
              <kbd>/todo</kbd> / <kbd>/meeting</kbd> for quick snippets.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function NotePageEditor({
  noteId,
  projectsOn,
  folders,
  allTags,
  phone = false,
  onDeleted,
  onBack,
  onMovePage,
  onIndentPage,
  onAddSubpage,
}: {
  noteId: string;
  projectsOn: boolean;
  folders: Folder[];
  allTags: NoteTag[];
  phone?: boolean;
  onDeleted: () => void;
  onBack: () => void;
  onMovePage: (id: string, dir: -1 | 1) => void;
  onIndentPage: (id: string, delta: -1 | 1) => void;
  onAddSubpage: (note: Note) => void;
}) {
  const navigate = useNavigate();
  const { isEnabled } = useModules();
  const knowledgeOn = isEnabled("knowledgeGraph");
  const flashcardsOn = isEnabled("flashcards");
  const slashEnabled = knowledgeOn || flashcardsOn;
  const detailQ = useNoteQuery(noteId);
  const mutations = useNoteMutations();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [previewContent, setPreviewContent] = useState("");
  const [projectId, setProjectId] = useState("");
  const [folderId, setFolderId] = useState("");
  const [color, setColor] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [linkTaskId, setLinkTaskId] = useState("");
  const [mode, setMode] = useState<"edit" | "preview" | "split">(() =>
    isTouchClient() || phone ? "edit" : "split",
  );
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const saveTimer = useRef<number | null>(null);
  const contentRef = useRef("");
  const titleRef = useRef("");
  const persistRef = useRef<() => void>(() => {});
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState("");
  const [slashStart, setSlashStart] = useState(0);
  const [slashCaret, setSlashCaret] = useState(0);
  const [suggestions, setSuggestions] = useState<{ id: string; title: string }[]>(
    [],
  );
  const [cardDialogOpen, setCardDialogOpen] = useState(false);
  const [cardFront, setCardFront] = useState("");
  const [cardBack, setCardBack] = useState("");
  const [newTagName, setNewTagName] = useState("");
  const [boardFullscreen, setBoardFullscreen] = useState(false);
  const [editorFullscreen, setEditorFullscreen] = useState(false);

  const note = detailQ.data?.note ?? null;
  const outgoing = detailQ.data?.outgoing ?? [];
  const backlinks = detailQ.data?.backlinks ?? [];
  const relatedTasks = detailQ.data?.relatedTasks ?? [];
  const noteTags = detailQ.data?.tags ?? [];
  const isCanvas = note?.contentFormat === "canvas";
  const isBoard = note?.contentFormat === "excalidraw";
  const fullBleed = isBoard || isCanvas;

  // Prefetch before early returns (hooks order).
  useEffect(() => {
    if (isBoard) prefetchExcalidrawPad();
  }, [isBoard]);

  useEffect(() => {
    setBoardFullscreen(false);
    setEditorFullscreen(false);
  }, [note?.id]);

  useEffect(() => {
    if (!editorFullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setEditorFullscreen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [editorFullscreen]);

  useEffect(() => {
    if (!note) return;
    // Only hydrate local draft when switching notes — never clobber typing after save.
    setTitle(note.title);
    setContent(note.content);
    setPreviewContent(note.content);
    contentRef.current = note.content;
    titleRef.current = note.title;
    setProjectId(note.projectId ?? "");
    setFolderId(note.folderId ?? "");
    setColor(note.color ?? "");
    dirtyRef.current = false;
    setDirty(false);
    setStatus("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- id-only reset
  }, [note?.id]);

  useEffect(() => {
    if (!note) return;
    setFolderId(note.folderId ?? "");
    setProjectId(note.projectId ?? "");
    setColor(note.color ?? "");
  }, [note?.folderId, note?.projectId, note?.color]);

  useEffect(() => {
    if (!projectsOn) return;
    void Promise.all([
      api.projects.list().catch(() => [] as Project[]),
      api.tasks.list().catch(() => [] as Task[]),
    ]).then(([p, t]) => {
      setProjects(p);
      setTasks(t.filter((x) => !x.archived));
    });
  }, [projectsOn]);

  const [noteTitles, setNoteTitles] = useState<Record<string, string>>({});
  useEffect(() => {
    const map: Record<string, string> = {};
    for (const [, data] of qc.getQueriesData({ queryKey: ["notes"] })) {
      if (Array.isArray(data)) {
        for (const n of data as Note[]) map[n.id] = n.title;
      }
    }
    if (Object.keys(map).length) setNoteTitles((prev) => ({ ...map, ...prev }));
    // Summary list — titles only; no board JSON.
    void api.notes.list({ archived: "all" }).then((rows) => {
      setNoteTitles(Object.fromEntries(rows.map((n) => [n.id, n.title])));
    });
  }, [noteId, backlinks.length, qc]);

  // Debounce markdown preview work off the keystroke path (esp. split mode on iPad).
  useEffect(() => {
    if (mode !== "preview" && mode !== "split") return;
    const delay = isTouchClient() || phone ? 220 : 120;
    const t = window.setTimeout(() => setPreviewContent(content), delay);
    return () => window.clearTimeout(t);
  }, [content, mode, phone]);

  async function persist(patch?: Partial<Note>) {
    if (!note) return;
    setStatus("saving");
    setError(null);
    try {
      const body: UpdateNoteInput = {};
      if (patch) {
        if ("title" in patch && patch.title !== undefined) {
          body.title = String(patch.title).trim() || note.title;
        }
        if ("content" in patch && patch.content !== undefined) {
          body.content = String(patch.content);
        }
        if ("projectId" in patch) {
          body.projectId = (patch.projectId as string | null) ?? null;
        }
        if ("folderId" in patch) {
          body.folderId = (patch.folderId as string | null) ?? null;
        }
        if ("color" in patch) {
          body.color = (patch.color as string | null) ?? null;
        }
        if ("pinned" in patch) body.pinned = Boolean(patch.pinned);
        if ("archived" in patch) body.archived = Boolean(patch.archived);
      } else {
        const nextTitle = titleRef.current.trim() || note.title;
        if (nextTitle !== note.title) body.title = nextTitle;
        if (contentRef.current !== note.content) {
          body.content = contentRef.current;
        }
      }
      if (Object.keys(body).length === 0) {
        dirtyRef.current = false;
        setDirty(false);
        setStatus("saved");
        return;
      }
      const sentContent = body.content;
      const sentTitle = body.title;
      const structureOnly = patch
        ? !("content" in patch) && !("title" in patch)
        : false;
      await mutations.updateNote.mutateAsync({ id: note.id, body });
      if (structureOnly) {
        setStatus("saved");
        return;
      }
      const titleNow = titleRef.current.trim() || note.title;
      const contentCaughtUp =
        sentContent === undefined || contentRef.current === sentContent;
      const titleCaughtUp =
        sentTitle === undefined || titleNow === sentTitle;
      if (contentCaughtUp && titleCaughtUp) {
        dirtyRef.current = false;
        setDirty(false);
        setStatus("saved");
      } else {
        // Typed during flight — keep dirty and flush via latest persistRef.
        dirtyRef.current = true;
        setDirty(true);
        setStatus("idle");
        if (saveTimer.current) window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => {
          persistRef.current();
        }, markdownSaveDebounceMs());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      setStatus("error");
    }
  }
  persistRef.current = () => {
    void persist();
  };

  function scheduleSave() {
    dirtyRef.current = true;
    setDirty(true);
    setStatus("idle");
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      persistRef.current();
    }, markdownSaveDebounceMs());
  }

  useEffect(() => {
    function onVis() {
      if (document.visibilityState !== "hidden") return;
      if (!dirtyRef.current) return;
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      persistRef.current();
    }
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      if (dirtyRef.current) persistRef.current();
    };
  }, [noteId]);

  function runSnippet(snippet: MdSnippet) {
    const el = taRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = applyMdSnippet(content, start, end, snippet);
    setContent(next.value);
    contentRef.current = next.value;
    scheduleSave();
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.selectionStart, next.selectionEnd);
    });
  }

  function applyTextAtSlash(insertion: string) {
    const next = replaceSlashRange(content, slashStart, slashCaret, insertion);
    setContent(next.value);
    contentRef.current = next.value;
    setSlashOpen(false);
    scheduleSave();
    requestAnimationFrame(() => {
      const el = taRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  }

  function applyLocalSlash(cmd: string) {
    const text = LOCAL_SLASH_SNIPPETS[cmd];
    if (!text) return;
    applyTextAtSlash(text);
  }

  function syncSlashFromCaret(value: string, caret: number) {
    const hit = detectSlashTrigger(value, caret);
    if (!hit) {
      setSlashOpen(false);
      return;
    }
    const local = parseLocalSlash(hit.query);
    // Exact local snippet query → keep knowledge menu closed; Enter expands it.
    if (local && hit.query.replace(/^\//, "").trim().toLowerCase() === local) {
      setSlashOpen(false);
      setSlashStart(hit.start);
      setSlashCaret(caret);
      setSlashQuery(hit.query);
      return;
    }
    if (!slashEnabled) {
      setSlashOpen(false);
      return;
    }
    // Prefix of a knowledge command or open picker
    setSlashOpen(true);
    setSlashStart(hit.start);
    setSlashCaret(caret);
    setSlashQuery(hit.query);
  }

  function onEditorKeyDown(e: ReactKeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    const hit = detectSlashTrigger(el.value, el.selectionStart);
    if (!hit) return;
    const local = parseLocalSlash(hit.query);
    const exact =
      local && hit.query.replace(/^\//, "").trim().toLowerCase() === local;
    if (exact && (e.key === "Enter" || e.key === "Tab" || e.key === " ")) {
      e.preventDefault();
      setSlashStart(hit.start);
      setSlashCaret(el.selectionStart);
      applyLocalSlash(local);
    }
  }

  useEffect(() => {
    if (!slashOpen || !knowledgeOn) return;
    const q = slashQuery
      .replace(/^\//, "")
      .replace(/^(define|link|see|map|card)\b\s*/i, "");
    const t = window.setTimeout(() => {
      void api.knowledge.suggest(q.trim() || undefined).then(setSuggestions);
    }, 120);
    return () => window.clearTimeout(t);
  }, [slashOpen, slashQuery, knowledgeOn]);

  function openMakeCardFromSelection() {
    const el = taRef.current;
    const selected =
      el && el.selectionStart !== el.selectionEnd
        ? content.slice(el.selectionStart, el.selectionEnd).trim()
        : "";
    setCardFront(selected);
    setCardBack("");
    setCardDialogOpen(true);
  }

  async function onSlashAction(action: SlashAction) {
    if (action.type === "cancel") {
      setSlashOpen(false);
      return;
    }
    if (action.type === "card") {
      applyTextAtSlash("");
      openMakeCardFromSelection();
      return;
    }
    if (action.type === "map") {
      setSlashOpen(false);
      navigate(note ? `/knowledge?focus=${note.id}` : "/knowledge");
      return;
    }
    if (!note) return;
    if (action.type === "define") {
      const res = await api.knowledge.define({
        term: action.term,
        definition: action.definition,
        folderId: folderId || null,
        sourceNoteId: note.id,
      });
      applyTextAtSlash(res.wiki);
      return;
    }
    if (action.type === "link") {
      applyTextAtSlash(`[[${action.title}]]`);
      return;
    }
    if (action.type === "see") {
      const res = await api.knowledge.relate({
        fromNoteId: note.id,
        toTitle: action.title,
        label: "See also",
      });
      applyTextAtSlash(`\n${res.insertion}`);
    }
  }

  async function attachTag(tagId: string) {
    if (!note) return;
    await mutations.addNoteTag.mutateAsync({ noteId: note.id, tagId });
    await detailQ.refetch();
  }

  async function detachTag(tagId: string) {
    if (!note) return;
    await mutations.removeNoteTag.mutateAsync({ noteId: note.id, tagId });
    await detailQ.refetch();
  }

  async function createAndAttachTag(e: FormEvent) {
    e.preventDefault();
    if (!note || !newTagName.trim()) return;
    const tag = await mutations.createTag.mutateAsync({
      name: newTagName.trim(),
    });
    setNewTagName("");
    await mutations.addNoteTag.mutateAsync({ noteId: note.id, tagId: tag.id });
    await detailQ.refetch();
  }

  const wikiTitles = useMemo(() => listWikiLinks(content), [content]);
  const availableTags = allTags.filter(
    (t) => !noteTags.some((nt) => nt.id === t.id),
  );

  if (detailQ.isLoading && !note) {
    return <div className="empty">Loading page…</div>;
  }
  if (detailQ.error && !note) {
    return (
      <div>
        <p className="settings-field-error">
          {detailQ.error instanceof Error
            ? detailQ.error.message
            : "Failed to load"}
        </p>
        <Link to="/notes">Back</Link>
      </div>
    );
  }
  if (!note) return <div className="empty">Page not found.</div>;

  return (
    <div
      className={
        fullBleed
          ? "note-page-editor note-page-editor-board note-print-root"
          : "note-page-editor note-print-root"
      }
      style={
        color ? ({ "--page-tint": color } as CSSProperties) : undefined
      }
    >
      <div className="note-page-toolbar no-print">
        <div className="note-page-toolbar-main">
          {(phone || fullBleed) && (
            <button
              className="btn secondary notes-phone-back"
              type="button"
              onClick={onBack}
            >
              ← Pages
            </button>
          )}
          <div className="note-page-title-wrap">
            <input
              className="input note-title-input"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                titleRef.current = e.target.value;
                scheduleSave();
              }}
              aria-label="Page title"
            />
            <span
              className="note-type-badge"
              title={isCanvas ? "Canvas page" : isBoard ? "Excalidraw board" : "Text page"}
              aria-label={isCanvas ? "Canvas page" : isBoard ? "Excalidraw board" : "Text page"}
            >
              <NoteKindIcon board={isBoard} canvas={isCanvas} size={16} />
            </span>
          </div>
        </div>
        <div className="note-page-actions">
          <span className="entity-meta">
            {status === "saving"
              ? "Saving…"
              : status === "saved"
                ? "Saved"
                : dirty
                  ? "Editing…"
                  : ""}
          </span>
        {isBoard && (
          <button
            className="btn secondary"
            type="button"
            title="Draw on the full screen"
            onClick={() => setBoardFullscreen((v) => !v)}
          >
            {boardFullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
        )}
        {!isBoard && !isCanvas && (
            <>
              <button
                className="btn secondary"
                type="button"
                title="Download Markdown"
                onClick={() => downloadMarkdown(title || note.title, content)}
              >
                .md
              </button>
              <button
                className="btn secondary"
                type="button"
                title="Print"
                onClick={() => {
                  if (mode === "edit") setMode("preview");
                  window.setTimeout(() => window.print(), 50);
                }}
              >
                Print
              </button>
            </>
          )}
          <span className="note-page-order" role="group" aria-label="Page order">
            <button
              className="btn ghost"
              type="button"
              title="Move page up"
              onClick={() => onMovePage(note.id, -1)}
            >
              ↑
            </button>
            <button
              className="btn ghost"
              type="button"
              title="Move page down"
              onClick={() => onMovePage(note.id, 1)}
            >
              ↓
            </button>
            <button
              className="btn ghost"
              type="button"
              title="Promote subpage"
              disabled={!(note.pageLevel ?? 0)}
              onClick={() => onIndentPage(note.id, -1)}
            >
              ⇤
            </button>
            <button
              className="btn ghost"
              type="button"
              title="Make subpage"
              disabled={(note.pageLevel ?? 0) >= 2}
              onClick={() => onIndentPage(note.id, 1)}
            >
              ⇥
            </button>
            <button
              className="btn ghost"
              type="button"
              title="Add a subpage under this page"
              disabled={(note.pageLevel ?? 0) >= 2}
              onClick={() => onAddSubpage(note)}
            >
              + Sub
            </button>
          </span>
          <button
            className="btn secondary"
            type="button"
            onClick={() => void persist({ pinned: !note.pinned })}
          >
            {note.pinned ? "Unpin" : "Pin"}
          </button>
          <button
            className="btn secondary"
            type="button"
            onClick={() => void persist({ archived: !note.archived })}
          >
            {note.archived ? "Unarchive" : "Archive"}
          </button>
          <button
            className="btn secondary"
            type="button"
            onClick={async () => {
              if (!confirm(`Delete “${note.title}”?`)) return;
              await mutations.removeNote.mutateAsync(note.id);
              onDeleted();
            }}
          >
            Delete
          </button>
        </div>
      </div>

      <h1 className="note-print-title print-only">{title || note.title}</h1>

      <div className="note-meta-row no-print">
        <label>
          Notebook
          <select
            className="select"
            value={folderId}
            onChange={(e) => {
              const next = e.target.value;
              setFolderId(next);
              void persist({ folderId: next || null });
            }}
          >
            <option value="">None</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {folderBreadcrumb(folders, f.id)}
              </option>
            ))}
          </select>
        </label>
        {projectsOn && (
          <label>
            Project
            <select
              className="select"
              value={projectId}
              onChange={(e) => {
                const next = e.target.value;
                setProjectId(next);
                void persist({ projectId: next || null });
              }}
            >
              <option value="">None</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Tint
          <select
            className="select"
            value={color}
            onChange={(e) => {
              const next = e.target.value;
              setColor(next);
              void persist({ color: next || null });
            }}
          >
            {PAGE_COLORS.map((c) => (
              <option key={c || "none"} value={c}>
                {c ? c : "None"}
              </option>
            ))}
          </select>
        </label>
        {!fullBleed && (
          <div className="note-view-toggle" role="group" aria-label="View mode">
            {(
              [
                ["edit", "Edit"],
                ["split", "Split"],
                ["preview", "Preview"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={mode === id ? "active" : ""}
                onClick={() => {
                  setMode(id);
                  if (id === "split") setEditorFullscreen(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {!fullBleed && mode !== "split" && (
          <button
            className="btn secondary"
            type="button"
            title={
              editorFullscreen
                ? "Exit fullscreen (Esc)"
                : "Fullscreen editor / preview"
            }
            onClick={() => setEditorFullscreen((v) => !v)}
          >
            {editorFullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
        )}
        {isBoard && (
          <span className="status-badge" title="Excalidraw whiteboard">
            Excalidraw board
          </span>
        )}
      </div>

      {!isBoard && (
        <div className="notes-tag-row no-print">
          <span className="section-label">Tags</span>
          <div className="notes-tag-chips">
            {noteTags.map((t) => (
              <button
                key={t.id}
                type="button"
                className="notes-tag-chip active"
                style={
                  t.color
                    ? ({ "--tag-color": t.color } as CSSProperties)
                    : undefined
                }
                title="Remove tag"
                onClick={() => void detachTag(t.id)}
              >
                {t.name} ×
              </button>
            ))}
            {availableTags.length > 0 && (
              <select
                className="select notes-tag-select"
                value=""
                aria-label="Add tag"
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) void attachTag(id);
                }}
              >
                <option value="">Add tag…</option>
                {availableTags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
            <form className="notes-tag-create" onSubmit={(e) => void createAndAttachTag(e)}>
              <input
                className="input"
                placeholder="New tag"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
              />
              <button className="btn secondary" type="submit" disabled={!newTagName.trim()}>
                Add
              </button>
            </form>
          </div>
        </div>
      )}

      {isCanvas ? (
        <Suspense fallback={<div className="empty">Loading page…</div>}>
          <CanvasPage
            key={note.id}
            note={note}
            title={title}
            onTitleChange={(t) => {
              setTitle(t);
              titleRef.current = t;
              scheduleSave();
            }}
            onContentChange={(serialized) => {
              contentRef.current = serialized;
              setDirty(true);
              void persist({ content: serialized });
            }}
            fullscreen={boardFullscreen}
            onFullscreenChange={setBoardFullscreen}
          />
        </Suspense>
      ) : isBoard ? (
        <Suspense fallback={<div className="empty">Loading board…</div>}>
          {/* Use server note.content — local content state starts empty and
              would mount Excalidraw blank, then never re-apply initialData. */}
          <ExcalidrawPad
            key={note.id}
            noteId={note.id}
            content={note.content}
            fullscreen={boardFullscreen}
            onFullscreenChange={setBoardFullscreen}
            onSceneChange={(serialized) => {
              contentRef.current = serialized;
              setContent(serialized);
              setDirty(true);
              void persist({ content: serialized });
            }}
          />
        </Suspense>
      ) : (
        <>
          {(mode === "edit" || mode === "split") && (
            <div
              className="md-toolbar md-toolbar-sticky no-print"
              role="toolbar"
              aria-label="Formatting"
            >
              {MD_TOOLBAR.map(({ label, title: tip, snip }) => (
                <button
                  key={label}
                  type="button"
                  className="btn secondary"
                  title={tip}
                  onClick={() => runSnippet(snip)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="btn secondary"
                title="Insert an Excalidraw drawing into this page (also /draw)"
                onMouseEnter={prefetchExcalidrawPad}
                onFocus={prefetchExcalidrawPad}
                onClick={() => {
                  runSnippet({ kind: "wrap", before: EXCALIDRAW_FENCE, after: "" });
                  // Drawings render in the preview pane — make sure one is visible.
                  if (mode === "edit") setMode(phone || isTouchClient() ? "preview" : "split");
                }}
              >
                ✏️ Drawing
              </button>
              {(knowledgeOn || flashcardsOn) && (
                <button
                  type="button"
                  className="btn secondary"
                  title="Slash commands"
                  onClick={() => {
                    const el = taRef.current;
                    if (!el) return;
                    const start = el.selectionStart;
                    const next =
                      content.slice(0, start) + "/" + content.slice(start);
                    setContent(next);
                    contentRef.current = next;
                    const caret = start + 1;
                    requestAnimationFrame(() => {
                      el.focus();
                      el.setSelectionRange(caret, caret);
                      syncSlashFromCaret(next, caret);
                    });
                  }}
                >
                  /
                </button>
              )}
              {flashcardsOn && (
                <button
                  type="button"
                  className="btn secondary"
                  title="Make flashcard from selection"
                  onClick={() => openMakeCardFromSelection()}
                >
                  Card
                </button>
              )}
            </div>
          )}

          <div
            className={
              mode === "split"
                ? "note-split"
                : `note-split note-split-single${editorFullscreen ? " is-fullscreen" : ""}`
            }
          >
            {editorFullscreen && (
              <button
                type="button"
                className="excalidraw-fs-btn"
                title="Exit fullscreen (Esc)"
                aria-label="Exit fullscreen"
                onClick={() => setEditorFullscreen(false)}
              >
                Exit fullscreen
              </button>
            )}
            {(mode === "edit" || mode === "split") && (
              <div className="note-editor-stack no-print">
                <textarea
                  ref={taRef}
                  className="input note-textarea"
                  value={content}
                  onChange={(e) => {
                    const value = e.target.value;
                    const caret = e.target.selectionStart;
                    setContent(value);
                    contentRef.current = value;
                    scheduleSave();
                    syncSlashFromCaret(value, caret);
                  }}
                  onKeyDown={onEditorKeyDown}
                  onKeyUp={(e) => {
                    const el = e.currentTarget;
                    syncSlashFromCaret(el.value, el.selectionStart);
                  }}
                  onClick={(e) => {
                    const el = e.currentTarget;
                    syncSlashFromCaret(el.value, el.selectionStart);
                  }}
                  placeholder={
                    slashEnabled
                      ? knowledgeOn
                        ? "Write in Markdown. $x$ / $$…$$ for TeX. Type / for define, link, todo, meeting…"
                        : "Write in Markdown. $x$ / $$…$$ for TeX. Type /card or /todo."
                      : "Write in Markdown. $x$ or $$…$$ for TeX. /h1 /todo /meeting /draw · link with [[Title]]."
                  }
                  spellCheck
                />
                {slashEnabled && (
                  <KnowledgeSlashMenu
                    open={slashOpen}
                    query={slashQuery}
                    suggestions={suggestions}
                    onQueryChange={setSlashQuery}
                    onAction={(a) => void onSlashAction(a)}
                    onClose={() => setSlashOpen(false)}
                    knowledgeEnabled={knowledgeOn}
                    flashcardsEnabled={flashcardsOn}
                  />
                )}
              </div>
            )}
            {(mode === "preview" || mode === "split") && (
              <div className="note-preview note-print-body">
                {previewContent.trim() ? (
                  renderMarkdownPreview(previewContent, {
                    renderExcalidraw: (sceneJson, index) => (
                      <EmbeddedExcalidrawBlock
                        key={`excalidraw-${index}`}
                        noteId={note.id}
                        index={index}
                        content={sceneJson}
                        onChange={(serialized) => {
                          const next = replaceExcalidrawFence(
                            contentRef.current,
                            index,
                            serialized,
                          );
                          contentRef.current = next;
                          setContent(next);
                          setPreviewContent(next);
                          scheduleSave();
                        }}
                      />
                    ),
                  })
                ) : (
                  <span className="entity-meta">Nothing to preview.</span>
                )}
              </div>
            )}
          </div>

          {flashcardsOn && (
            <div className="note-flashcard-bar no-print">
              <Suspense fallback={null}>
                <SpeakButton
                  text={(title || content).slice(0, 400)}
                  label="Speak"
                />
              </Suspense>
              <Link className="btn secondary" to="/flashcards">
                Review cards
              </Link>
            </div>
          )}

          <div className="note-side no-print">
            <div>
              <div className="section-label">Wiki links</div>
              {wikiTitles.length === 0 ? (
                <p className="entity-meta">None in this page.</p>
              ) : (
                <ul className="link-list">
                  {wikiTitles.map((t) => {
                    const resolved = outgoing.find(
                      (l: NoteLink) =>
                        l.targetTitle.toLowerCase() === t.toLowerCase(),
                    );
                    return (
                      <li key={t}>
                        {resolved?.targetNoteId ? (
                          <Link to={`/notes/${resolved.targetNoteId}`}>
                            [[{t}]]
                          </Link>
                        ) : (
                          <span className="wiki-unresolved">[[{t}]]</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div>
              <div className="section-label">Backlinks</div>
              {backlinks.length === 0 ? (
                <p className="entity-meta">No pages link here yet.</p>
              ) : (
                <ul className="link-list">
                  {backlinks.map((l) => (
                    <li key={l.id}>
                      <Link to={`/notes/${l.sourceNoteId}`}>
                        {noteTitles[l.sourceNoteId] ?? "Linked page"}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="section-label">Linked tasks</div>
              {relatedTasks.length === 0 ? (
                <p className="entity-meta">None linked.</p>
              ) : (
                <ul className="link-list">
                  {relatedTasks.map((l) => {
                    const task = tasks.find((t) => t.id === l.taskId);
                    return (
                      <li key={l.id}>
                        {task ? (
                          <>
                            <Link to="/tasks">{task.title}</Link>{" "}
                            <button
                              type="button"
                              className="btn ghost"
                              onClick={() =>
                                void api.notes
                                  .unlinkTask(note.id, l.taskId)
                                  .then(() => detailQ.refetch())
                              }
                            >
                              Unlink
                            </button>
                          </>
                        ) : (
                          l.taskId
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <form
                className="notes-inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!linkTaskId) return;
                  void api.notes
                    .linkTask(note.id, linkTaskId)
                    .then(() => {
                      setLinkTaskId("");
                      return detailQ.refetch();
                    });
                }}
              >
                <select
                  className="select"
                  value={linkTaskId}
                  onChange={(e) => setLinkTaskId(e.target.value)}
                  aria-label="Link task"
                >
                  <option value="">Link a task…</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                <button
                  className="btn secondary"
                  type="submit"
                  disabled={!linkTaskId}
                >
                  Link
                </button>
              </form>
            </div>
          </div>
        </>
      )}

      {error && <p className="settings-field-error no-print">{error}</p>}

      {flashcardsOn && (
        <Suspense fallback={null}>
          <MakeFlashcardDialog
            open={cardDialogOpen}
            onClose={() => setCardDialogOpen(false)}
            noteId={note.id}
            noteTitle={title || note.title}
            initialFront={cardFront}
            initialBack={cardBack}
          />
        </Suspense>
      )}
    </div>
  );
}
