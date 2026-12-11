import { useEffect, useMemo, useState, type CSSProperties, type DragEvent } from "react";
import type { Folder } from "@dms/shared";
import {
  buildFolderTree,
  flattenVisible,
  folderDepthMap,
  FOLDER_DRAG_MIME,
  loadExpandedIds,
  moveParentOptions,
  NOTE_DRAG_MIME,
  REMINDER_DRAG_MIME,
  saveExpandedIds,
  siblingReorderUpdates,
  TASK_DRAG_MIME,
} from "../lib/folderTree";

type Props = {
  folders: Folder[];
  selectedId: string | null;
  maxFolderDepth: number;
  expandStorageKey?: string;
  emptyLabel?: string;
  onSelect: (folderId: string) => void;
  onCreate: (parentId: string | null) => void;
  onRename: (folder: Folder) => void;
  onDelete: (folder: Folder) => void;
  onMove: (folder: Folder, parentId: string | null) => void;
  /** Persist sibling order after a drag reorder. */
  onReorder?: (updates: { id: string; sortOrder: number }[]) => void;
  /** Drop a dragged task onto a folder. */
  onDropTask?: (taskId: string, folderId: string) => void;
  /** Drop a dragged note or board onto a notebook. */
  onDropNote?: (noteId: string, folderId: string) => void;
  /** Drop a dragged reminder onto a folder. */
  onDropReminder?: (reminderId: string, folderId: string) => void;
};

function hasType(e: DragEvent, mime: string) {
  return e.dataTransfer.types.includes(mime);
}

function isFolderDrag(e: DragEvent) {
  return hasType(e, FOLDER_DRAG_MIME);
}

function isNoteDrag(e: DragEvent, allowPlain: boolean) {
  if (hasType(e, NOTE_DRAG_MIME)) return true;
  if (!allowPlain || isFolderDrag(e) || hasType(e, TASK_DRAG_MIME)) return false;
  return hasType(e, "text/plain");
}

function isReminderDrag(e: DragEvent) {
  return hasType(e, REMINDER_DRAG_MIME);
}

function isTaskDrag(e: DragEvent) {
  if (
    hasType(e, NOTE_DRAG_MIME) ||
    isFolderDrag(e) ||
    hasType(e, REMINDER_DRAG_MIME)
  )
    return false;
  return hasType(e, TASK_DRAG_MIME) || hasType(e, "text/plain");
}

export default function FolderTree({
  folders,
  selectedId,
  maxFolderDepth,
  expandStorageKey = "dms-folder-expand",
  emptyLabel = "No folders yet",
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onMove,
  onReorder,
  onDropTask,
  onDropNote,
  onDropReminder,
}: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(() =>
    loadExpandedIds(expandStorageKey),
  );
  const [menuId, setMenuId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(
    null,
  );
  const [reorderOverId, setReorderOverId] = useState<string | null>(null);

  const treeFolders = useMemo(
    () => folders.filter((f) => !f.isInbox),
    [folders],
  );
  const tree = useMemo(() => buildFolderTree(treeFolders), [treeFolders]);
  const depths = useMemo(() => folderDepthMap(treeFolders), [treeFolders]);
  const display = useMemo(
    () => flattenVisible(tree, expanded),
    [tree, expanded],
  );

  useEffect(() => {
    saveExpandedIds(expanded, expandStorageKey);
  }, [expanded, expandStorageKey]);

  useEffect(() => {
    if (!menuId && !movingId) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as HTMLElement;
      if (!t.closest?.(".folder-row") && !t.closest?.(".folder-move-panel")) {
        setMenuId(null);
        setMovingId(null);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menuId, movingId]);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onFolderDragStart(e: DragEvent, folderId: string) {
    if (!onReorder) return;
    if ((e.target as HTMLElement).closest?.("[data-folder-no-drag]")) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(FOLDER_DRAG_MIME, folderId);
    e.dataTransfer.effectAllowed = "move";
    setDraggingFolderId(folderId);
    setMenuId(null);
  }

  function onFolderDragEnd() {
    setDraggingFolderId(null);
    setReorderOverId(null);
    setDropTargetId(null);
  }

  function onFolderDragOver(e: DragEvent, folderId: string) {
    if (isFolderDrag(e) && onReorder) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      if (reorderOverId !== folderId) setReorderOverId(folderId);
      return;
    }
    const noteDrag = Boolean(onDropNote) && isNoteDrag(e, Boolean(onDropNote));
    const reminderDrag = Boolean(onDropReminder) && isReminderDrag(e);
    const taskDrag = Boolean(onDropTask) && isTaskDrag(e);
    if (!noteDrag && !reminderDrag && !taskDrag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dropTargetId !== folderId) setDropTargetId(folderId);
  }

  function onFolderDrop(e: DragEvent, folderId: string) {
    e.preventDefault();
    e.stopPropagation();

    const folderDragId = e.dataTransfer.getData(FOLDER_DRAG_MIME);
    if (folderDragId && onReorder) {
      const updates = siblingReorderUpdates(
        treeFolders,
        folderDragId,
        folderId,
      );
      setDraggingFolderId(null);
      setReorderOverId(null);
      if (updates) onReorder(updates);
      return;
    }

    setDropTargetId(null);
    const noteId =
      e.dataTransfer.getData(NOTE_DRAG_MIME) ||
      (onDropNote ? e.dataTransfer.getData("text/plain") : "");
    if (noteId && onDropNote) {
      onDropNote(noteId, folderId);
      return;
    }

    const reminderId = e.dataTransfer.getData(REMINDER_DRAG_MIME);
    if (reminderId && onDropReminder) {
      onDropReminder(reminderId, folderId);
      return;
    }

    if (!onDropTask) return;
    const taskId =
      e.dataTransfer.getData(TASK_DRAG_MIME) ||
      e.dataTransfer.getData("text/plain");
    if (taskId) onDropTask(taskId, folderId);
  }

  const movingFolder = movingId
    ? folders.find((f) => f.id === movingId) ?? null
    : null;
  const parentChoices = movingFolder
    ? moveParentOptions(treeFolders, movingFolder.id)
    : [];

  return (
    <div className="folder-tree">
      {display.length === 0 && (
        <div className="folder-tree-empty">{emptyLabel}</div>
      )}
      {display.map((node) => {
        const canExpand = node.children.length > 0;
        const isOpen = expanded.has(node.id);
        const depth = depths.get(node.id) ?? node.depth;
        const canNest = depth < maxFolderDepth;
        const indent = Math.max(0, depth - 1);

        return (
          <div
            key={node.id}
            className={`folder-row${indent > 0 ? " nested" : ""}${selectedId === node.id ? " active" : ""}${menuId === node.id ? " menu-open" : ""}${dropTargetId === node.id ? " drop-target" : ""}${draggingFolderId === node.id ? " is-dragging" : ""}${reorderOverId === node.id && draggingFolderId !== node.id ? " reorder-over" : ""}`}
            style={{ "--folder-depth": indent } as CSSProperties}
            draggable={Boolean(onReorder)}
            title={onReorder ? "Drag to reorder" : undefined}
            onDragStart={(e) => onFolderDragStart(e, node.id)}
            onDragEnd={onFolderDragEnd}
            onDragOver={(e) => onFolderDragOver(e, node.id)}
            onDragLeave={(e) => {
              const next = e.relatedTarget as Node | null;
              if (next && e.currentTarget.contains(next)) return;
              setDropTargetId((id) => (id === node.id ? null : id));
              setReorderOverId((id) => (id === node.id ? null : id));
            }}
            onDrop={(e) => onFolderDrop(e, node.id)}
          >
            <button
              type="button"
              className="folder-twist"
              data-folder-no-drag
              aria-label={isOpen ? "Collapse" : "Expand"}
              disabled={!canExpand}
              onClick={(e) => {
                e.stopPropagation();
                if (canExpand) toggle(node.id);
              }}
            >
              {canExpand ? (isOpen ? "▾" : "▸") : ""}
            </button>
            <button
              type="button"
              className="folder-select"
              onClick={() => onSelect(node.id)}
            >
              <span className="folder-name">{node.name}</span>
            </button>
            <button
              type="button"
              className="folder-more"
              data-folder-no-drag
              aria-label="Folder actions"
              onClick={(e) => {
                e.stopPropagation();
                setMenuId((id) => (id === node.id ? null : node.id));
                setMovingId(null);
              }}
            >
              ···
            </button>
            {menuId === node.id && (
              <div className="folder-menu" role="menu" data-folder-no-drag>
                {canNest && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuId(null);
                      setExpanded((prev) => {
                        const next = new Set(prev);
                        next.add(node.id);
                        return next;
                      });
                      onCreate(node.id);
                    }}
                  >
                    New subfolder
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuId(null);
                    onRename(node);
                  }}
                >
                  Rename
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuId(null);
                    setMovingId(node.id);
                  }}
                >
                  Move…
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="danger"
                  onClick={() => {
                    setMenuId(null);
                    onDelete(node);
                  }}
                >
                  Delete
                </button>
              </div>
            )}
          </div>
        );
      })}

      {movingFolder && (
        <div className="folder-move-panel">
          <div className="folder-move-title">
            Move “{movingFolder.name}” under
          </div>
          <button
            type="button"
            className={movingFolder.parentId === null ? "active" : undefined}
            onClick={() => {
              onMove(movingFolder, null);
              setMovingId(null);
            }}
          >
            (Top level)
          </button>
          {parentChoices.map((p) => (
            <button
              key={p.id}
              type="button"
              className={
                movingFolder.parentId === p.id ? "active" : undefined
              }
              onClick={() => {
                onMove(movingFolder, p.id);
                setMovingId(null);
              }}
            >
              {p.name}
            </button>
          ))}
          <button
            type="button"
            className="btn secondary folder-move-cancel"
            onClick={() => setMovingId(null)}
          >
            Cancel
          </button>
        </div>
      )}

      <button
        type="button"
        className="btn secondary folder-add-root"
        onClick={() => onCreate(null)}
      >
        + Folder
      </button>
    </div>
  );
}
