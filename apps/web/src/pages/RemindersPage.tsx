import { type DragEvent, type FormEvent, useEffect, useMemo, useState } from "react";
import type { Folder, Reminder } from "@dms/shared";
import { api } from "../api/client";
import FolderTree from "../components/FolderTree";
import { usePhoneUi } from "../hooks/useCompactUi";
import { useShowTaskLocationPath } from "../hooks/useEntityTaskColors";
import { useFolderIncludeDescendants } from "../hooks/useFolderIncludeDescendants";
import {
  useCreateFolderMutation,
  useFoldersQuery,
  useRemoveFolderMutation,
  useUpdateFolderMutation,
} from "../hooks/useFolders";
import {
  useCreateReminderMutation,
  useRemoveReminderMutation,
  useRemindersQuery,
  useUpdateReminderMutation,
} from "../hooks/useReminders";
import { useMaxFolderDepth } from "../hooks/useSettings";
import { useTimeFormat } from "../hooks/useTimeFormat";
import {
  collectFolderDescendantIds,
  flattenAllFolders,
  folderPathLabel,
  REMINDER_DRAG_MIME,
} from "../lib/folderTree";
import { reminderIsCurrentOrFuture } from "../lib/reminderWhen";

function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultFireLocal(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() + 30);
  d.setSeconds(0, 0);
  return toLocalInputValue(d.toISOString());
}

function formatWhen(iso: string, hour12: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12,
  });
}

export default function RemindersPage() {
  const phone = usePhoneUi();
  const [timeFormat] = useTimeFormat();
  const hour12 = timeFormat === "12h";
  const [showLocationPath] = useShowTaskLocationPath();
  const [includeSubfolders] = useFolderIncludeDescendants();
  const maxFolderDepth = useMaxFolderDepth();

  const foldersQuery = useFoldersQuery("task");
  const remindersQuery = useRemindersQuery();
  const createReminder = useCreateReminderMutation();
  const updateReminder = useUpdateReminderMutation();
  const removeReminder = useRemoveReminderMutation();
  const createFolder = useCreateFolderMutation();
  const updateFolder = useUpdateFolderMutation();
  const removeFolder = useRemoveFolderMutation();

  const folders = foldersQuery.data ?? [];
  const folderChoices = useMemo(() => flattenAllFolders(folders), [folders]);

  const [folderId, setFolderId] = useState<string | null>(null);
  const [listsOpen, setListsOpen] = useState(false);
  const [allDropActive, setAllDropActive] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [fireLocal, setFireLocal] = useState(defaultFireLocal);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editFireLocal, setEditFireLocal] = useState("");
  const [editFolderId, setEditFolderId] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  useEffect(() => {
    if (folderId && !folders.some((f) => f.id === folderId)) {
      setFolderId(null);
    }
  }, [folderId, folders]);

  const selectedFolder = folderId
    ? (folders.find((f) => f.id === folderId) ?? null)
    : null;
  const allowedFolderIds = useMemo(() => {
    if (!folderId) return null;
    return includeSubfolders
      ? collectFolderDescendantIds(folders, folderId)
      : new Set([folderId]);
  }, [folderId, folders, includeSubfolders]);

  const upcoming = useMemo(() => {
    const rows = (remindersQuery.data ?? []).filter(
      (r) => r.objectType === "standalone" && reminderIsCurrentOrFuture(r),
    );
    if (!allowedFolderIds) return rows;
    return rows.filter(
      (r) => r.folderId != null && allowedFolderIds.has(r.folderId),
    );
  }, [remindersQuery.data, allowedFolderIds]);

  function openEdit(r: Reminder) {
    setEditing(r);
    setEditTitle(r.title ?? "");
    setEditFireLocal(toLocalInputValue(r.fireAt));
    setEditFolderId(r.folderId ?? null);
    setError(null);
  }

  function closeEdit() {
    setEditing(null);
    setEditTitle("");
    setEditFireLocal("");
    setEditFolderId(null);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !fireLocal) return;
    setBusy(true);
    try {
      const fireAt = new Date(fireLocal).toISOString();
      await createReminder.mutateAsync({
        title: title.trim(),
        fireAt,
        minutesBefore: 0,
        objectType: "standalone",
        folderId: folderId,
      });
      setTitle("");
      setFireLocal(defaultFireLocal());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create");
    } finally {
      setBusy(false);
    }
  }

  async function onSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing || !editTitle.trim() || !editFireLocal) return;
    setEditBusy(true);
    try {
      const fireAt = new Date(editFireLocal).toISOString();
      await updateReminder.mutateAsync({
        id: editing.id,
        body: {
          title: editTitle.trim(),
          fireAt,
          folderId: editFolderId,
        },
      });
      closeEdit();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setEditBusy(false);
    }
  }

  async function onSnooze(id: string) {
    try {
      await api.reminders.snooze(id, { preset: "10m" });
      await remindersQuery.refetch();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Snooze failed");
    }
  }

  async function onRemove(id: string) {
    try {
      await removeReminder.mutateAsync(id);
      if (editing?.id === id) closeEdit();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  async function moveReminderToFolder(
    reminderId: string,
    destFolderId: string | null,
  ) {
    try {
      await updateReminder.mutateAsync({
        id: reminderId,
        body: { folderId: destFolderId },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not move reminder");
    }
  }

  function onReminderDragStart(e: DragEvent, reminder: Reminder) {
    e.dataTransfer.setData(REMINDER_DRAG_MIME, reminder.id);
    e.dataTransfer.setData("text/plain", reminder.id);
    e.dataTransfer.effectAllowed = "move";
    setDraggingId(reminder.id);
  }

  function onReminderDragEnd() {
    setDraggingId(null);
    setAllDropActive(false);
  }

  async function onCreateFolder(parentId: string | null) {
    const name = prompt(parentId ? "Subfolder name" : "Folder name");
    if (!name?.trim()) return;
    try {
      await createFolder.mutateAsync({
        name: name.trim(),
        parentId: parentId ?? undefined,
        kind: "task",
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not create folder");
    }
  }

  async function onRenameFolder(folder: Folder) {
    const name = prompt("Rename folder", folder.name);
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
      `Delete “${folder.name}” and all subfolders?\nReminders in those folders will be unassigned (not deleted).`,
    );
    if (!ok) return;
    try {
      await removeFolder.mutateAsync(folder.id);
      await remindersQuery.refetch();
      if (folderId === folder.id) setFolderId(null);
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

  async function onReorderFolders(
    updates: { id: string; sortOrder: number }[],
  ) {
    try {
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

  function reminderRow(r: Reminder) {
    const folderLabel = folderPathLabel(folders, r.folderId);
    const locationLabel =
      folderLabel !== "Inbox" &&
      (showLocationPath || !folderId || r.folderId !== folderId)
        ? folderLabel
        : null;
    return (
      <li key={r.id} className="entity-row">
        <button
          type="button"
          className={`entity-row-main linkish-block${draggingId === r.id ? " is-dragging" : ""}`}
          draggable={!phone}
          onDragStart={(e) => onReminderDragStart(e, r)}
          onDragEnd={onReminderDragEnd}
          onClick={() => openEdit(r)}
          title={phone ? undefined : "Drag onto a folder to file"}
        >
          <div className="entity-title">{r.title ?? "Reminder"}</div>
          <div className="entity-meta">
            {formatWhen(r.fireAt, hour12)}
            {locationLabel ? (
              <span className="task-location-path">
                {" · "}
                {locationLabel}
              </span>
            ) : null}
          </div>
        </button>
        <div className="entity-row-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={() => openEdit(r)}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => void onSnooze(r.id)}
          >
            Snooze 10m
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => void onRemove(r.id)}
          >
            Delete
          </button>
        </div>
      </li>
    );
  }

  return (
    <div className={`page reminders-page tasks-page${phone ? " ms-todo" : ""}`}>
      {!phone && (
        <div className="page-head">
          <div>
            <h1>{selectedFolder ? selectedFolder.name : "Reminders"}</h1>
            <p>
              {selectedFolder
                ? `Folder “${selectedFolder.name}”`
                : "Standalone reminders. File them in the same folders as tasks."}
            </p>
          </div>
        </div>
      )}

      <div
        className={`tasks-layout${phone && listsOpen ? " lists-drawer-open" : ""}`}
      >
        {phone && (
          <button
            type="button"
            className="todo-lists-toggle"
            aria-expanded={listsOpen}
            aria-controls="reminders-list-nav"
            onClick={() => setListsOpen((v) => !v)}
          >
            <span className="todo-lists-current">
              {selectedFolder ? selectedFolder.name : "All reminders"}
            </span>
            <span className="todo-lists-hint">
              {listsOpen ? "Hide" : "Lists"}
            </span>
          </button>
        )}
        {phone && listsOpen && (
          <button
            type="button"
            className="tasks-lists-scrim"
            aria-label="Close lists"
            onClick={() => setListsOpen(false)}
          />
        )}
        <div
          id="reminders-list-nav"
          className={`list-nav${listsOpen ? " open" : ""}`}
          aria-hidden={phone && !listsOpen ? true : undefined}
        >
          {(!phone || listsOpen) && (
            <>
              <button
                type="button"
                className={`${!folderId ? "active" : ""}${allDropActive ? " drop-target" : ""}`}
                onClick={() => {
                  setFolderId(null);
                  setListsOpen(false);
                }}
                onDragOver={(e) => {
                  if (
                    !e.dataTransfer.types.includes(REMINDER_DRAG_MIME) &&
                    !draggingId
                  )
                    return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setAllDropActive(true);
                }}
                onDragLeave={() => setAllDropActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setAllDropActive(false);
                  const id =
                    e.dataTransfer.getData(REMINDER_DRAG_MIME) ||
                    e.dataTransfer.getData("text/plain");
                  if (id) void moveReminderToFolder(id, null);
                }}
              >
                All
              </button>
              <div className="section-label">Folders</div>
              <p className="folder-drop-hint">
                Drag a reminder onto a folder (or All) to file it.
              </p>
              <FolderTree
                folders={folders}
                selectedId={folderId}
                maxFolderDepth={maxFolderDepth}
                expandStorageKey="dms-reminder-folder-expand"
                emptyLabel="No folders yet — create one, or use the same folders as Tasks"
                onSelect={(id) => {
                  setFolderId(id);
                  setListsOpen(false);
                }}
                onCreate={(parentId) => void onCreateFolder(parentId)}
                onRename={(f) => void onRenameFolder(f)}
                onDelete={(f) => void onDeleteFolder(f)}
                onMove={(f, parentId) => void onMoveFolder(f, parentId)}
                onReorder={(updates) => void onReorderFolders(updates)}
                onDropReminder={(id, destFolderId) =>
                  void moveReminderToFolder(id, destFolderId)
                }
              />
            </>
          )}
        </div>

        <div className="task-panel">
          <form
            className="quick-add reminder-add"
            onSubmit={(e) => void onCreate(e)}
          >
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Remind me to…"
              aria-label="Reminder title"
            />
            <input
              className="input"
              type="datetime-local"
              value={fireLocal}
              onChange={(e) => setFireLocal(e.target.value)}
              aria-label="When"
            />
            <button className="btn" type="submit" disabled={busy || !title.trim()}>
              {busy ? "Adding…" : "Add"}
            </button>
          </form>

          {error && <p className="settings-field-error">{error}</p>}

          <section className="settings-section settings-section-spaced">
            {upcoming.length === 0 ? (
              <p className="empty">
                {selectedFolder
                  ? "No upcoming reminders in this folder."
                  : "No upcoming reminders."}
              </p>
            ) : (
              <ul className="entity-list">
                {upcoming.map((r) => reminderRow(r))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {editing && (
        <div className="modal-backdrop" onClick={closeEdit}>
          <form
            className="modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void onSaveEdit(e)}
          >
            <h2>Edit reminder</h2>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="reminder-edit-title">Title</label>
                <input
                  id="reminder-edit-title"
                  className="input"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="Remind me to…"
                  autoFocus
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="reminder-edit-when">When</label>
                <input
                  id="reminder-edit-when"
                  className="input"
                  type="datetime-local"
                  value={editFireLocal}
                  onChange={(e) => setEditFireLocal(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="reminder-edit-folder">Folder</label>
                <select
                  id="reminder-edit-folder"
                  className="input"
                  value={editFolderId ?? ""}
                  onChange={(e) =>
                    setEditFolderId(e.target.value ? e.target.value : null)
                  }
                >
                  <option value="">Unfiled</option>
                  {folderChoices.map((f) => (
                    <option key={f.id} value={f.id}>
                      {folderPathLabel(folders, f.id)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn secondary"
                type="button"
                onClick={closeEdit}
                disabled={editBusy}
              >
                Cancel
              </button>
              <button
                className="btn"
                type="submit"
                disabled={editBusy || !editTitle.trim() || !editFireLocal}
              >
                {editBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
