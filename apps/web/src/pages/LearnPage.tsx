/**
 * Learn — work through textbook problems with the PDF beside a canvas page.
 *
 * Tree: folders of kind "learn"; level names default by depth
 * (Topic → Book → Part → Chapter → Problem → Sub problem) and can be renamed
 * per node. Canvases are canvas notes filed in those folders. A PDF attaches
 * to any node (usually the Book); everything beneath it opens that PDF.
 */
import {
  type CSSProperties,
  type PointerEvent as RPointerEvent,
  type ReactNode,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  type Folder,
  type LearnFolderMeta,
  type Note,
  defaultLearnLevel,
  emptyCanvasDoc,
  parseLearnMeta,
} from "@dms/shared";
import {
  useCreateFolderMutation,
  useFoldersQuery,
  useRemoveFolderMutation,
  useUpdateFolderMutation,
} from "../hooks/useFolders";
import { useNoteMutations, useNoteQuery, useNotesQuery } from "../hooks/useNotes";
import { usePhoneUi } from "../hooks/useCompactUi";
import { deleteFile, loadFile, uploadFile } from "../lib/fileStore";
import type { CanvasPageApi } from "../components/canvas/CanvasPage";
import "../styles/learn.css";

const CanvasPage = lazy(() => import("../components/canvas/CanvasPage"));
const PdfViewer = lazy(() => import("../components/learn/PdfViewer"));

type Status = NonNullable<LearnFolderMeta["status"]>;
const STATUS: { id: Status; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "stuck", label: "Stuck" },
  { id: "done", label: "Done" },
];

const EXPAND_KEY = "dms-learn-expanded";
const SPLIT_KEY = "dms-learn-split";
const TREE_KEY = "dms-learn-tree-collapsed";

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode */
  }
}

type Tree = {
  byId: Map<string, Folder>;
  children: Map<string | null, Folder[]>;
  depth: (id: string) => number;
  ancestors: (id: string) => Folder[]; // root → self
  descendants: (id: string) => Set<string>;
};

function buildTree(folders: Folder[]): Tree {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const children = new Map<string | null, Folder[]>();
  for (const f of folders) {
    const key = f.parentId && byId.has(f.parentId) ? f.parentId : null;
    const list = children.get(key) ?? [];
    list.push(f);
    children.set(key, list);
  }
  for (const list of children.values())
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const ancestors = (id: string) => {
    const out: Folder[] = [];
    const seen = new Set<string>();
    let cur = byId.get(id);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      out.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return out;
  };
  const descendants = (id: string) => {
    const out = new Set<string>([id]);
    const stack = [id];
    while (stack.length) {
      for (const c of children.get(stack.pop()!) ?? []) {
        if (!out.has(c.id)) {
          out.add(c.id);
          stack.push(c.id);
        }
      }
    }
    return out;
  };
  return { byId, children, depth: (id) => ancestors(id).length - 1, ancestors, descendants };
}

function levelName(f: Folder, depth: number): string {
  return parseLearnMeta(f.meta).level || defaultLearnLevel(depth);
}

export default function LearnPage() {
  const { noteId } = useParams<{ noteId?: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const phone = usePhoneUi();

  const foldersQ = useFoldersQuery("learn");
  const folders = foldersQ.data ?? [];
  const tree = useMemo(() => buildTree(folders), [folders]);
  const learnIds = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);
  const notesQ = useNotesQuery({ archived: false });
  const canvases = useMemo(
    () => (notesQ.data ?? []).filter((n) => n.folderId && learnIds.has(n.folderId)),
    [notesQ.data, learnIds],
  );
  const canvasesByFolder = useMemo(() => {
    const m = new Map<string, Note[]>();
    for (const n of canvases) {
      const list = m.get(n.folderId!) ?? [];
      list.push(n);
      m.set(n.folderId!, list);
    }
    for (const list of m.values()) list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return m;
  }, [canvases]);

  const createFolder = useCreateFolderMutation();
  const updateFolder = useUpdateFolderMutation();
  const removeFolder = useRemoveFolderMutation();
  const noteMut = useNoteMutations();

  const openNote = canvases.find((n) => n.id === noteId) ?? null;
  const selectedFolderId = openNote?.folderId ?? params.get("f");
  const selected = selectedFolderId ? tree.byId.get(selectedFolderId) ?? null : null;

  function selectFolder(id: string | null) {
    const next = new URLSearchParams(params);
    if (id) next.set("f", id);
    else next.delete("f");
    if (noteId) navigate({ pathname: "/learn", search: next.toString() ? `?${next}` : "" });
    else setParams(next, { replace: true });
  }

  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => readJson(EXPAND_KEY, {}));
  useEffect(() => writeJson(EXPAND_KEY, expanded), [expanded]);
  useEffect(() => {
    // Reveal the selection.
    if (!selected) return;
    const anc = tree.ancestors(selected.id).slice(0, -1);
    if (anc.some((a) => !expanded[a.id])) {
      setExpanded((e) => ({ ...e, ...Object.fromEntries(anc.map((a) => [a.id, true])) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, tree]);

  const [treeCollapsed, setTreeCollapsed] = useState<boolean>(() => readJson(TREE_KEY, false));
  useEffect(() => writeJson(TREE_KEY, treeCollapsed), [treeCollapsed]);
  const [split, setSplit] = useState<number>(() => readJson(SPLIT_KEY, 0.48));
  useEffect(() => writeJson(SPLIT_KEY, split), [split]);
  const [pdfHidden, setPdfHidden] = useState(false);
  const [phoneTab, setPhoneTab] = useState<"tree" | "pdf" | "canvas">(noteId ? "canvas" : "tree");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // ---- PDF resolution: nearest ancestor (inclusive) with a PDF ----
  const pdfOwner = useMemo(() => {
    if (!selected) return null;
    const anc = tree.ancestors(selected.id);
    for (let i = anc.length - 1; i >= 0; i--) {
      if (parseLearnMeta(anc[i]!.meta).pdfFileId) return anc[i]!;
    }
    return null;
  }, [selected, tree]);
  const ownerMeta = parseLearnMeta(pdfOwner?.meta);
  const selMeta = parseLearnMeta(selected?.meta);

  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfErr, setPdfErr] = useState<string | null>(null);
  useEffect(() => {
    setPdfErr(null);
    if (!ownerMeta.pdfFileId) {
      setPdfBlob(null);
      return;
    }
    let alive = true;
    setPdfBlob(null);
    loadFile(ownerMeta.pdfFileId)
      .then((b) => alive && setPdfBlob(b))
      .catch((e) => alive && setPdfErr(e instanceof Error ? e.message : "Could not load PDF"));
    return () => {
      alive = false;
    };
  }, [ownerMeta.pdfFileId]);

  const [pdfPage, setPdfPage] = useState(1);
  const [jump, setJump] = useState<{ page: number; nonce: number } | null>(null);
  const initialPage = selMeta.page ?? ownerMeta.lastPage ?? 1;

  // Opening a different problem jumps to its pinned page.
  const lastSelRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selected || selected.id === lastSelRef.current) return;
    lastSelRef.current = selected.id;
    if (selMeta.page) setJump({ page: selMeta.page, nonce: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  // Remember reading position on the PDF owner (debounced).
  const pageSaveTimer = useRef<number | null>(null);
  const onPageChange = useCallback(
    (p: number) => {
      setPdfPage(p);
      if (!pdfOwner) return;
      if (pageSaveTimer.current) window.clearTimeout(pageSaveTimer.current);
      const owner = pdfOwner;
      pageSaveTimer.current = window.setTimeout(() => {
        const meta = parseLearnMeta(owner.meta);
        if (meta.lastPage === p) return;
        void updateFolder.mutateAsync({ id: owner.id, body: { meta: JSON.stringify({ ...meta, lastPage: p }) } });
      }, 1500);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pdfOwner?.id, pdfOwner?.meta],
  );

  // ---- mutations ----
  async function setMeta(f: Folder, patch: Partial<LearnFolderMeta>) {
    const meta = { ...parseLearnMeta(f.meta), ...patch };
    for (const k of Object.keys(meta) as (keyof LearnFolderMeta)[]) if (meta[k] === undefined) delete meta[k];
    await updateFolder.mutateAsync({ id: f.id, body: { meta: JSON.stringify(meta) } });
  }

  async function addChild(parent: Folder | null) {
    const depth = parent ? tree.depth(parent.id) + 1 : 0;
    const lvl = parent && depth > 0 ? defaultLearnLevel(depth) : "Topic";
    const siblings = tree.children.get(parent?.id ?? null) ?? [];
    const suggestion = depth >= 4 ? `${lvl} ${siblings.length + 1}` : "";
    const name = prompt(`New ${lvl.toLowerCase()} name`, suggestion);
    if (!name?.trim()) return;
    try {
      // New problems remember the page you're reading.
      const meta: LearnFolderMeta = {};
      if (depth >= 4 && pdfBlob && pdfPage) meta.page = pdfPage;
      if (depth >= 4) meta.status = "todo";
      const f = await createFolder.mutateAsync({
        name: name.trim(),
        parentId: parent?.id ?? null,
        kind: "learn",
        meta: Object.keys(meta).length ? JSON.stringify(meta) : null,
      });
      if (parent) setExpanded((e) => ({ ...e, [parent.id]: true }));
      selectFolder(f.id);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Could not create");
    }
  }

  async function rename(f: Folder) {
    const name = prompt("Rename", f.name);
    if (!name?.trim() || name.trim() === f.name) return;
    await updateFolder.mutateAsync({ id: f.id, body: { name: name.trim() } });
  }

  async function renameLevel(f: Folder) {
    const depth = tree.depth(f.id);
    const cur = parseLearnMeta(f.meta).level ?? "";
    const next = prompt(`Level name for “${f.name}” (blank = ${defaultLearnLevel(depth)})`, cur);
    if (next === null) return;
    await setMeta(f, { level: next.trim() || undefined });
  }

  async function move(f: Folder, dir: -1 | 1) {
    const sibs = tree.children.get(f.parentId && tree.byId.has(f.parentId) ? f.parentId : null) ?? [];
    const i = sibs.findIndex((s) => s.id === f.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sibs.length) return;
    const order = [...sibs];
    [order[i], order[j]] = [order[j]!, order[i]!];
    for (let k = 0; k < order.length; k++) {
      if (order[k]!.sortOrder !== k) await updateFolder.mutateAsync({ id: order[k]!.id, body: { sortOrder: k } });
    }
  }

  async function remove(f: Folder) {
    const ids = tree.descendants(f.id);
    const notes = canvases.filter((n) => n.folderId && ids.has(n.folderId));
    const pdfs = [...ids].map((id) => parseLearnMeta(tree.byId.get(id)?.meta).pdfFileId).filter(Boolean) as string[];
    const msg = `Delete “${f.name}”${ids.size > 1 ? ` and ${ids.size - 1} item(s) inside` : ""}?\n${notes.length} canvas page(s)${pdfs.length ? ` and ${pdfs.length} PDF(s)` : ""} will be deleted.`;
    if (!confirm(msg)) return;
    setBusy("Deleting…");
    try {
      for (const n of notes) await noteMut.removeNote.mutateAsync(n.id);
      for (const id of pdfs) await deleteFile(id).catch(() => undefined);
      await removeFolder.mutateAsync(f.id);
      if (selected && ids.has(selected.id)) selectFolder(f.parentId ?? null);
    } finally {
      setBusy(null);
    }
  }

  async function attachPdf(f: Folder) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setBusy(`Uploading ${file.name}…`);
      setErr(null);
      try {
        const old = parseLearnMeta(f.meta).pdfFileId;
        const stored = await uploadFile(file);
        await setMeta(f, { pdfFileId: stored.id, pdfName: stored.name, lastPage: 1 });
        if (old) void deleteFile(old).catch(() => undefined);
        selectFolder(selected?.id ?? f.id);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Upload failed");
      } finally {
        setBusy(null);
      }
    };
    input.click();
  }

  async function detachPdf(f: Folder) {
    const id = parseLearnMeta(f.meta).pdfFileId;
    if (!id || !confirm("Remove this PDF? Canvas pages are kept.")) return;
    await setMeta(f, { pdfFileId: undefined, pdfName: undefined, lastPage: undefined });
    void deleteFile(id).catch(() => undefined);
  }

  /** Where a new PDF should attach from the current selection: its Book ancestor, else itself. */
  function pdfTarget(f: Folder): Folder {
    const anc = tree.ancestors(f.id);
    return anc[1] ?? anc[0] ?? f;
  }

  async function newCanvas(f: Folder) {
    const existing = canvasesByFolder.get(f.id) ?? [];
    const title = existing.length ? `${f.name} — attempt ${existing.length + 1}` : f.name;
    const n = await noteMut.createNote.mutateAsync({
      title,
      folderId: f.id,
      contentFormat: "canvas",
      content: JSON.stringify(emptyCanvasDoc()),
    });
    setExpanded((e) => ({ ...e, [f.id]: true }));
    if (selMetaOf(f).status === "todo") void setMeta(f, { status: "doing" });
    navigate(`/learn/${n.id}`);
    setPhoneTab("canvas");
  }

  function selMetaOf(f: Folder) {
    return parseLearnMeta(f.meta);
  }

  async function deleteCanvas(n: Note) {
    if (!confirm(`Delete canvas “${n.title}”?`)) return;
    await noteMut.removeNote.mutateAsync(n.id);
    if (n.id === noteId) navigate({ pathname: "/learn", search: n.folderId ? `?f=${n.folderId}` : "" });
  }

  // ---- progress (done / tracked problems beneath a node) ----
  const progress = useMemo(() => {
    const m = new Map<string, { done: number; total: number }>();
    const visit = (id: string): { done: number; total: number } => {
      const kids = tree.children.get(id) ?? [];
      const meta = parseLearnMeta(tree.byId.get(id)?.meta);
      let done = 0;
      let total = 0;
      if (meta.status) {
        total += 1;
        if (meta.status === "done") done += 1;
      }
      for (const k of kids) {
        const r = visit(k.id);
        done += r.done;
        total += r.total;
      }
      m.set(id, { done, total });
      return { done, total };
    };
    for (const root of tree.children.get(null) ?? []) visit(root.id);
    return m;
  }, [tree]);

  // ---- splitter ----
  const bodyRef = useRef<HTMLDivElement>(null);
  function startSplit(e: RPointerEvent) {
    e.preventDefault();
    const rect = bodyRef.current?.getBoundingClientRect();
    if (!rect) return;
    const move = (ev: PointerEvent) => setSplit(Math.min(0.8, Math.max(0.2, (ev.clientX - rect.left) / rect.width)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const canvasApi = useRef<CanvasPageApi | null>(null);

  // ---- render tree ----
  function renderNode(f: Folder, depth: number): ReactNode {
    const kids = tree.children.get(f.id) ?? [];
    const notes = canvasesByFolder.get(f.id) ?? [];
    const open = expanded[f.id] ?? depth < 1;
    const meta = parseLearnMeta(f.meta);
    const prog = progress.get(f.id);
    const hasChildren = kids.length > 0 || notes.length > 0;
    const isSel = selected?.id === f.id && !noteId;
    const childLevel = defaultLearnLevel(depth + 1);
    return (
      <li key={f.id}>
        <div
          className={`lt-row${isSel ? " active" : ""}${selected?.id === f.id ? " in-path" : ""}`}
          style={{ "--depth": depth } as CSSProperties}
        >
          <button
            type="button"
            className="lt-caret"
            aria-label={open ? "Collapse" : "Expand"}
            disabled={!hasChildren}
            onClick={() => setExpanded((e) => ({ ...e, [f.id]: !open }))}
          >
            {hasChildren ? (open ? "▾" : "▸") : ""}
          </button>
          <button
            type="button"
            className="lt-label"
            onClick={() => {
              selectFolder(f.id);
              if (phone) setPhoneTab(meta.pdfFileId || pdfOwner ? "pdf" : "tree");
            }}
            onDoubleClick={() => setExpanded((e) => ({ ...e, [f.id]: !open }))}
          >
            <span className={`lt-level lv-${Math.min(depth, 5)}`}>{levelName(f, depth)}</span>
            {meta.status && <span className={`lt-status st-${meta.status}`} title={meta.status} />}
            <span className="lt-name">{f.name}</span>
            {meta.pdfFileId && <span className="lt-pdf" title={meta.pdfName}>PDF</span>}
            {meta.page && <span className="lt-page" title="Pinned page">p.{meta.page}</span>}
            {prog && prog.total > 0 && !meta.status && (
              <span className="lt-prog" title="Problems done">
                {prog.done}/{prog.total}
              </span>
            )}
          </button>
          <button type="button" className="lt-more" aria-label="Actions" onClick={() => setMenuFor(menuFor === f.id ? null : f.id)}>
            ⋯
          </button>
          {menuFor === f.id && (
            <div className="lt-menu" onMouseLeave={() => setMenuFor(null)}>
              <button type="button" onClick={() => { setMenuFor(null); void addChild(f); }}>+ Add {childLevel.toLowerCase()}</button>
              <button type="button" onClick={() => { setMenuFor(null); void newCanvas(f); }}>+ New canvas</button>
              <hr />
              <button type="button" onClick={() => { setMenuFor(null); void attachPdf(f); }}>
                {meta.pdfFileId ? "Replace PDF…" : "Attach PDF…"}
              </button>
              {meta.pdfFileId && <button type="button" onClick={() => { setMenuFor(null); void detachPdf(f); }}>Remove PDF</button>}
              {pdfBlob && selected?.id === f.id && (
                <button type="button" onClick={() => { setMenuFor(null); void setMeta(f, { page: pdfPage }); }}>📌 Pin to page {pdfPage}</button>
              )}
              {meta.page && <button type="button" onClick={() => { setMenuFor(null); void setMeta(f, { page: undefined }); }}>Unpin page</button>}
              <hr />
              <div className="lt-menu-status">
                {STATUS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={meta.status === s.id ? "on" : ""}
                    onClick={() => { setMenuFor(null); void setMeta(f, { status: meta.status === s.id ? undefined : s.id }); }}
                  >
                    <span className={`lt-status st-${s.id}`} /> {s.label}
                  </button>
                ))}
              </div>
              <hr />
              <button type="button" onClick={() => { setMenuFor(null); void rename(f); }}>Rename</button>
              <button type="button" onClick={() => { setMenuFor(null); void renameLevel(f); }}>Rename level (“{levelName(f, depth)}”)</button>
              <button type="button" onClick={() => { setMenuFor(null); void move(f, -1); }}>Move up</button>
              <button type="button" onClick={() => { setMenuFor(null); void move(f, 1); }}>Move down</button>
              <button type="button" className="danger" onClick={() => { setMenuFor(null); void remove(f); }}>Delete…</button>
            </div>
          )}
        </div>
        {open && hasChildren && (
          <ul>
            {notes.map((n) => (
              <li key={n.id}>
                <div className={`lt-row lt-canvas${n.id === noteId ? " active" : ""}`} style={{ "--depth": depth + 1 } as CSSProperties}>
                  <span className="lt-caret" />
                  <button
                    type="button"
                    className="lt-label"
                    onMouseEnter={() => void import("../components/canvas/CanvasPage")}
                    onClick={() => {
                      navigate(`/learn/${n.id}`);
                      setPhoneTab("canvas");
                    }}
                  >
                    <span className="lt-canvas-icon">✎</span>
                    <span className="lt-name">{n.title}</span>
                  </button>
                  <button type="button" className="lt-more" aria-label="Delete canvas" title="Delete canvas" onClick={() => void deleteCanvas(n)}>
                    ✕
                  </button>
                </div>
              </li>
            ))}
            {kids.map((k) => renderNode(k, depth + 1))}
          </ul>
        )}
      </li>
    );
  }

  const roots = tree.children.get(null) ?? [];
  const crumbs = selected ? tree.ancestors(selected.id) : [];
  const showPdf = Boolean(pdfOwner) && !pdfHidden;

  const pdfPane = (
    <div className="learn-pdf">
      {pdfErr ? (
        <div className="empty">
          {pdfErr}
          {pdfOwner && (
            <button type="button" className="btn secondary" onClick={() => void attachPdf(pdfOwner)}>
              Re-attach PDF
            </button>
          )}
        </div>
      ) : !pdfBlob ? (
        <div className="empty">Loading PDF…</div>
      ) : (
        <Suspense fallback={<div className="empty">Loading viewer…</div>}>
          <PdfViewer
            key={ownerMeta.pdfFileId}
            blob={pdfBlob}
            name={ownerMeta.pdfName}
            initialPage={initialPage}
            jump={jump}
            onPageChange={onPageChange}
            onClip={
              openNote
                ? (clip) => canvasApi.current?.insertImage(clip.src, clip.width, clip.height, `${ownerMeta.pdfName ?? "PDF"} p.${clip.page}`)
                : undefined
            }
          />
        </Suspense>
      )}
    </div>
  );

  const workPane = openNote ? (
    <LearnCanvas key={openNote.id} noteId={openNote.id} apiRef={canvasApi} />
  ) : (
    <FolderOverview
      folder={selected}
      depth={selected ? tree.depth(selected.id) : -1}
      crumbs={crumbs}
      kids={selected ? tree.children.get(selected.id) ?? [] : roots}
      canvases={selected ? canvasesByFolder.get(selected.id) ?? [] : []}
      pdfOwner={pdfOwner}
      pdfPage={pdfBlob ? pdfPage : null}
      progress={progress}
      onSelect={(id) => selectFolder(id)}
      onAddChild={() => void addChild(selected)}
      onNewCanvas={() => selected && void newCanvas(selected)}
      onAttachPdf={() => selected && void attachPdf(pdfTarget(selected))}
      onOpenCanvas={(id) => navigate(`/learn/${id}`)}
      onPin={() => selected && void setMeta(selected, { page: pdfPage })}
      onStatus={(s) => selected && void setMeta(selected, { status: s })}
    />
  );

  return (
    <div className={`learn${phone ? " learn-phone" : ""}${treeCollapsed && !phone ? " tree-collapsed" : ""}`}>
      {phone && (
        <div className="learn-phone-tabs" role="tablist">
          {(["tree", "pdf", "canvas"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={phoneTab === t} className={phoneTab === t ? "active" : ""} onClick={() => setPhoneTab(t)}>
              {t === "tree" ? "Library" : t === "pdf" ? "PDF" : openNote ? "Canvas" : "Overview"}
            </button>
          ))}
        </div>
      )}

      {(!phone || phoneTab === "tree") && (
        <aside className="learn-tree">
          {!phone && treeCollapsed ? (
            <button type="button" className="btn ghost learn-tree-expand" title="Show library" onClick={() => setTreeCollapsed(false)}>
              ☰
            </button>
          ) : (
            <>
              <div className="learn-tree-head">
                <h1>Learn</h1>
                <button type="button" className="btn" onClick={() => void addChild(null)}>
                  + Topic
                </button>
                {!phone && (
                  <button type="button" className="btn ghost" title="Hide library" onClick={() => setTreeCollapsed(true)}>
                    «
                  </button>
                )}
              </div>
              {busy && <p className="entity-meta">{busy}</p>}
              {err && <p className="settings-field-error">{err}</p>}
              {foldersQ.isPending ? (
                <p className="entity-meta">Loading…</p>
              ) : roots.length === 0 ? (
                <div className="empty learn-empty">
                  <strong>Start a library</strong>
                  <p>Add a topic (e.g. “Linear Algebra”), then a book inside it, attach the book’s PDF, and add chapters and problems as you go.</p>
                </div>
              ) : (
                <ul className="lt-root">{roots.map((r) => renderNode(r, 0))}</ul>
              )}
            </>
          )}
        </aside>
      )}

      {phone ? (
        phoneTab === "pdf" ? (
          pdfOwner ? pdfPane : <div className="empty">No PDF attached here yet.</div>
        ) : phoneTab === "canvas" ? (
          <div className="learn-work">{workPane}</div>
        ) : null
      ) : (
        <div className="learn-body" ref={bodyRef}>
          {showPdf && (
            <>
              <div className="learn-pane" style={{ flexBasis: `${split * 100}%` }}>
                {pdfPane}
              </div>
              <div className="learn-splitter" onPointerDown={startSplit} title="Drag to resize" />
            </>
          )}
          <div className="learn-pane learn-work">
            {pdfOwner && (
              <button type="button" className="btn ghost learn-pdf-toggle" onClick={() => setPdfHidden((v) => !v)} title={pdfHidden ? "Show PDF" : "Hide PDF"}>
                {pdfHidden ? "◧ Show PDF" : "◨"}
              </button>
            )}
            {workPane}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function LearnCanvas({ noteId, apiRef }: { noteId: string; apiRef: { current: CanvasPageApi | null } }) {
  const q = useNoteQuery(noteId);
  const mut = useNoteMutations();
  const note = q.data?.note ?? null;
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("");
  const titleTimer = useRef<number | null>(null);
  const [fs, setFs] = useState(false);

  useEffect(() => {
    if (note) setTitle(note.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id]);

  if (q.isLoading && !note) return <div className="empty">Loading canvas…</div>;
  if (!note) return <div className="empty">Canvas not found.</div>;

  async function save(body: { content?: string; title?: string }) {
    setStatus("Saving…");
    try {
      await mut.updateNote.mutateAsync({ id: noteId, body });
      setStatus("Saved");
    } catch (e) {
      setStatus(e instanceof Error ? `Save failed: ${e.message}` : "Save failed");
    }
  }

  return (
    <div className="learn-canvas">
      <Suspense fallback={<div className="empty">Loading canvas…</div>}>
        <CanvasPage
          note={note}
          apiRef={apiRef}
          title={title}
          onTitleChange={(t) => {
            setTitle(t);
            if (titleTimer.current) window.clearTimeout(titleTimer.current);
            titleTimer.current = window.setTimeout(() => {
              if (t.trim()) void save({ title: t.trim() });
            }, 700);
          }}
          onContentChange={(content) => void save({ content })}
          fullscreen={fs}
          onFullscreenChange={setFs}
        />
      </Suspense>
      {status && <span className="learn-save-status">{status}</span>}
    </div>
  );
}

function FolderOverview({
  folder,
  depth,
  crumbs,
  kids,
  canvases,
  pdfOwner,
  pdfPage,
  progress,
  onSelect,
  onAddChild,
  onNewCanvas,
  onAttachPdf,
  onOpenCanvas,
  onPin,
  onStatus,
}: {
  folder: Folder | null;
  depth: number;
  crumbs: Folder[];
  kids: Folder[];
  canvases: Note[];
  pdfOwner: Folder | null;
  pdfPage: number | null;
  progress: Map<string, { done: number; total: number }>;
  onSelect: (id: string | null) => void;
  onAddChild: () => void;
  onNewCanvas: () => void;
  onAttachPdf: () => void;
  onOpenCanvas: (id: string) => void;
  onPin: () => void;
  onStatus: (s: Status | undefined) => void;
}) {
  const meta = parseLearnMeta(folder?.meta);
  const childLevel = defaultLearnLevel(depth + 1);
  const prog = folder ? progress.get(folder.id) : null;
  return (
    <div className="learn-overview">
      <nav className="learn-crumbs" aria-label="Breadcrumb">
        <button type="button" onClick={() => onSelect(null)}>Library</button>
        {crumbs.map((c, i) => (
          <span key={c.id}>
            {" / "}
            <button type="button" onClick={() => onSelect(c.id)} title={levelName(c, i)}>
              {c.name}
            </button>
          </span>
        ))}
      </nav>
      {folder ? (
        <>
          <div className="learn-ov-head">
            <span className={`lt-level lv-${Math.min(depth, 5)}`}>{levelName(folder, depth)}</span>
            <h2>{folder.name}</h2>
            {prog && prog.total > 0 && (
              <div className="learn-progress" title={`${prog.done} of ${prog.total} done`}>
                <div style={{ width: `${(prog.done / prog.total) * 100}%` }} />
                <span>
                  {prog.done}/{prog.total} done
                </span>
              </div>
            )}
          </div>
          <div className="learn-ov-actions">
            <button type="button" className="btn" onClick={onNewCanvas}>
              ✎ New canvas
            </button>
            <button type="button" className="btn secondary" onClick={onAddChild}>
              + Add {childLevel.toLowerCase()}
            </button>
            {!pdfOwner && (
              <button type="button" className="btn secondary" onClick={onAttachPdf}>
                📄 Attach PDF
              </button>
            )}
            {pdfPage && (
              <button type="button" className="btn secondary" onClick={onPin} title="Opening this item will jump the PDF to this page">
                📌 Pin to page {pdfPage}
              </button>
            )}
            <select
              className="select"
              value={meta.status ?? ""}
              onChange={(e) => onStatus((e.target.value || undefined) as Status | undefined)}
              aria-label="Status"
            >
              <option value="">No status</option>
              {STATUS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          {pdfOwner && (
            <p className="entity-meta">
              Reading <strong>{parseLearnMeta(pdfOwner.meta).pdfName}</strong>
              {pdfOwner.id !== folder.id ? ` (from ${pdfOwner.name})` : ""}
              {meta.page ? ` · pinned to page ${meta.page}` : ""}
            </p>
          )}
          {canvases.length > 0 && (
            <section>
              <h3>Canvases</h3>
              <ul className="learn-cards">
                {canvases.map((n) => (
                  <li key={n.id}>
                    <button type="button" className="learn-card" onClick={() => onOpenCanvas(n.id)}>
                      <strong>✎ {n.title}</strong>
                      <span>{n.content ? n.content.slice(0, 120) : new Date(n.updatedAt).toLocaleString()}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {kids.length > 0 && (
            <section>
              <h3>{kids.length === 1 ? childLevel : `${childLevel}s`}</h3>
              <ul className="learn-cards">
                {kids.map((k) => {
                  const km = parseLearnMeta(k.meta);
                  const kp = progress.get(k.id);
                  return (
                    <li key={k.id}>
                      <button type="button" className="learn-card" onClick={() => onSelect(k.id)}>
                        <strong>
                          {km.status && <span className={`lt-status st-${km.status}`} />} {k.name}
                        </strong>
                        <span>
                          {km.page ? `p.${km.page} · ` : ""}
                          {kp && kp.total ? `${kp.done}/${kp.total} done` : km.status ?? ""}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!canvases.length && !kids.length && (
            <p className="entity-meta">
              Empty. {depth >= 4 ? "Start a canvas to work this problem — use ✂ Clip on the PDF to copy the question onto it." : `Add a ${childLevel.toLowerCase()} or start a canvas.`}
            </p>
          )}
        </>
      ) : (
        <div className="learn-welcome">
          <h2>Learn</h2>
          <p>
            Organize what you study as <b>Topic → Book → Part → Chapter → Problem → Sub problem</b> (rename any level). Attach a book’s PDF and it opens beside a
            canvas page for every problem you work. Clip the question from the PDF onto the canvas, work it with ink, typing and equations, and mark it done.
          </p>
          <ol>
            <li>“+ Topic” in the library</li>
            <li>⋯ → Add book → ⋯ → Attach PDF…</li>
            <li>Add chapters / problems while you read — new problems remember the current PDF page</li>
            <li>“New canvas” on a problem, then ✂ Clip the question across</li>
          </ol>
        </div>
      )}
    </div>
  );
}
