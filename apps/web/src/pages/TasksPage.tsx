import {
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  isOpenTaskStatus,
  type Folder,
  type SmartListId,
  type Task,
} from "@dms/shared";
import FolderTree from "../components/FolderTree";
import { VirtualTaskList } from "../components/VirtualTaskList";
import {
  useCreateFolderMutation,
  useFoldersQuery,
  useRemoveFolderMutation,
  useUpdateFolderMutation,
} from "../hooks/useFolders";
import { useCompactUi, usePhoneUi } from "../hooks/useCompactUi";
import { useTaskTimer } from "../hooks/useTaskTimer";
import {
  useDefaultEstimatedMinutes,
  useMaxFolderDepth,
  useTaskEstimatePresets,
} from "../hooks/useSettings";
import EstimatePresetDropdown from "../components/EstimatePresetDropdown";
import { useActiveContext } from "../hooks/useContexts";
import { useFolderIncludeDescendants } from "../hooks/useFolderIncludeDescendants";
import {
  resolveTaskAccentColor,
  taskLocationPathLabel,
  useEntityTaskColors,
  useShowTaskLocationPath,
} from "../hooks/useEntityTaskColors";
import { useProjectsQuery } from "../hooks/useProjects";
import {
  useCreateReminderMutation,
  useRemindersQuery,
  useRemoveReminderMutation,
} from "../hooks/useReminders";
import {
  useArchiveTaskMutation,
  useCreateTaskMutation,
  useRemoveTaskMutation,
  useSubtasksQuery,
  useTasksQuery,
  useToggleTaskCompleteMutation,
  useUpdateTaskMutation,
} from "../hooks/useTasks";
import { useModules } from "../lib/modules";
import {
  formatDueDate,
  fromDateInputValue,
  toDateInputValue,
  todayDateInputValue,
} from "../lib/dates";
import {
  flattenAllFolders,
  folderPathLabel,
  TASK_DRAG_MIME,
} from "../lib/folderTree";

const SMART: { id: SmartListId; label: string; shortLabel: string }[] = [
  { id: "inbox", label: "Inbox", shortLabel: "Inbox" },
  { id: "today", label: "Today", shortLabel: "Today" },
  { id: "upcoming", label: "Upcoming", shortLabel: "Soon" },
  { id: "unscheduled", label: "Unscheduled", shortLabel: "Free" },
  { id: "completed", label: "Completed", shortLabel: "Done" },
  { id: "archive", label: "Archive", shortLabel: "Archive" },
];

function isOverdue(dueAt: string | null): boolean {
  if (!dueAt) return false;
  const due = new Date(dueAt);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due < today;
}

function descriptionPreview(description: string): string {
  const clean = description.replace(/\s+/g, " ").trim();
  return clean.length > 96 ? `${clean.slice(0, 93)}…` : clean;
}

export default function TasksPage() {
  const compact = useCompactUi();
  const phone = usePhoneUi();
  const { contextIdParam, contexts } = useActiveContext();
  const franklinAreaActive = useMemo(() => {
    if (!contextIdParam) return false;
    return contexts.find((c) => c.id === contextIdParam)?.kind === "franklin";
  }, [contextIdParam, contexts]);
  const [list, setList] = useState<SmartListId>("inbox");
  const [folderId, setFolderId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [title, setTitle] = useState("");
  const defaultEstimatedMinutes = useDefaultEstimatedMinutes();
  const estimatePresets = useTaskEstimatePresets();
  const [includeSubfolderTasks] = useFolderIncludeDescendants();
  const [showLocationPath] = useShowTaskLocationPath();
  const { colors: entityColors } = useEntityTaskColors();
  const projectsQuery = useProjectsQuery(
    contextIdParam ? { contextId: contextIdParam } : undefined,
  );
  const [minutes, setMinutes] = useState(String(defaultEstimatedMinutes));
  const [dueDate, setDueDate] = useState("");
  const [editing, setEditing] = useState<Task | null>(null);
  const [extraReminderMinutes, setExtraReminderMinutes] = useState("30");
  const { isEnabled } = useModules();
  const multipleRemindersEnabled = isEnabled("multipleTaskReminders");
  const { timeOn: taskTimersEnabled, busyTaskId: timerBusyTaskId, startTimer, stopTimer } =
    useTaskTimer();
  const [listsOpen, setListsOpen] = useState(false);
  const [expandedTaskIds, setExpandedTaskIds] = useState<Set<string>>(new Set());

  function toggleExpanded(taskId: string) {
    setExpandedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }

  useEffect(() => {
    setMinutes(String(defaultEstimatedMinutes));
  }, [defaultEstimatedMinutes]);

  const taskParams = useMemo(
    () =>
      folderId
        ? {
            folderId,
            q: q || undefined,
            contextId: contextIdParam,
            includeDescendants: includeSubfolderTasks,
          }
        : {
            list,
            q: q || undefined,
            contextId: contextIdParam,
          },
    [folderId, list, q, contextIdParam, includeSubfolderTasks],
  );

  const foldersQuery = useFoldersQuery("task");
  const tasksQuery = useTasksQuery(taskParams);
  const maxFolderDepth = useMaxFolderDepth();

  const createTask = useCreateTaskMutation();
  const toggleComplete = useToggleTaskCompleteMutation();
  const updateTask = useUpdateTaskMutation();
  const archiveTask = useArchiveTaskMutation();
  const removeTask = useRemoveTaskMutation();
  const remindersQuery = useRemindersQuery();
  const createReminder = useCreateReminderMutation();
  const removeReminder = useRemoveReminderMutation();
  const createFolder = useCreateFolderMutation();
  const updateFolder = useUpdateFolderMutation();
  const removeFolder = useRemoveFolderMutation();

  const folders = foldersQuery.data ?? [];
  const projects = projectsQuery.data ?? [];
  const tasks = tasksQuery.data ?? [];
  const inboxFolder = useMemo(
    () => folders.find((f) => f.isInbox) ?? null,
    [folders],
  );
  const folderChoices = useMemo(() => flattenAllFolders(folders), [folders]);
  const [inboxDropActive, setInboxDropActive] = useState(false);
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);

  async function moveTaskToFolder(taskId: string, nextFolderId: string | null) {
    const task =
      tasks.find((t) => t.id === taskId) ??
      (editing?.id === taskId ? editing : null);
    const inboxId = inboxFolder?.id ?? null;
    const normalize = (id: string | null | undefined) => {
      if (!id || id === inboxId) return inboxId;
      return id;
    };
    const current = normalize(task?.folderId ?? null);
    const next = normalize(nextFolderId);
    if (current === next) return;
    try {
      await updateTask.mutateAsync({
        id: taskId,
        body: { folderId: next },
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not move task");
    }
  }

  function onTaskDragStart(e: DragEvent, task: Task) {
    e.dataTransfer.setData(TASK_DRAG_MIME, task.id);
    e.dataTransfer.setData("text/plain", task.id);
    e.dataTransfer.effectAllowed = "move";
    setDraggingTaskId(task.id);
  }

  function onTaskDragEnd() {
    setDraggingTaskId(null);
    setInboxDropActive(false);
  }

  async function onQuickAdd(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await createTask.mutateAsync({
      title: title.trim(),
      estimatedMinutes: Number(minutes) || defaultEstimatedMinutes,
      folderId: folderId,
      dueAt: fromDateInputValue(dueDate),
      reminderMinutesBefore: 15,
    });
    setTitle("");
    setDueDate("");
    setMinutes(String(defaultEstimatedMinutes));
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    await updateTask.mutateAsync({
      id: editing.id,
      body: {
        title: editing.title,
        description: editing.description,
        priority: editing.priority,
        estimatedMinutes: editing.estimatedMinutes,
        dueAt: editing.dueAt,
        reminderMinutesBefore: editing.reminderMinutesBefore,
        folderId: editing.folderId,
      },
    });
    setEditing(null);
  }

  async function addExtraReminder() {
    if (!editing?.dueAt) return;
    const minutesBefore = Number(extraReminderMinutes);
    if (!Number.isFinite(minutesBefore) || minutesBefore < 0) return;
    const fireAt = new Date(
      new Date(editing.dueAt).getTime() - minutesBefore * 60_000,
    ).toISOString();
    await createReminder.mutateAsync({
      objectType: "task",
      objectId: editing.id,
      taskId: editing.id,
      fireAt,
      minutesBefore,
      triggerType: "offset",
    });
  }

  async function toggleTaskTimer(task: Task) {
    if (task.timerStartedAt) await stopTimer(task.id);
    else await startTimer(task.id);
    await tasksQuery.refetch();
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
      `Delete “${folder.name}” and all subfolders?\nTasks in those folders will be unassigned (not deleted).`,
    );
    if (!ok) return;
    try {
      await removeFolder.mutateAsync(folder.id);
      const deletedIds = new Set(
        folders
          .filter((f) => {
            let cur: Folder | undefined = f;
            const seen = new Set<string>();
            while (cur) {
              if (cur.id === folder.id) return true;
              if (!cur.parentId || seen.has(cur.id)) break;
              seen.add(cur.id);
              cur = folders.find((x) => x.id === cur!.parentId);
            }
            return false;
          })
          .map((f) => f.id),
      );
      deletedIds.add(folder.id);
      if (folderId && deletedIds.has(folderId)) {
        setFolderId(null);
        setList("inbox");
      }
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

  const selectedFolder = folderId
    ? folders.find((f) => f.id === folderId)
    : null;

  return (
    <div className={phone || compact ? "tasks-page ms-todo" : "tasks-page"}>
      {!phone && (
        <div className="page-head">
          <div>
            <h1>
              {selectedFolder
                ? selectedFolder.name
                : SMART.find((s) => s.id === list)?.label ?? "Tasks"}
            </h1>
            <p>
              {selectedFolder
                ? `Folder “${selectedFolder.name}” — includes tasks in subfolders`
                : "Capture work. Schedule it later in Planner."}
            </p>
          </div>
        </div>
      )}

      <div className={`tasks-layout${phone && listsOpen ? " lists-drawer-open" : ""}`}>
        {phone && (
          <button
            type="button"
            className="todo-lists-toggle"
            aria-expanded={listsOpen}
            aria-controls="tasks-list-nav"
            onClick={() => setListsOpen((v) => !v)}
          >
            <span className="todo-lists-current">
              {selectedFolder
                ? selectedFolder.name
                : (SMART.find((s) => s.id === list)?.label ?? "Inbox")}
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
          id="tasks-list-nav"
          className={`list-nav${listsOpen ? " open" : ""}`}
          aria-hidden={phone && !listsOpen ? true : undefined}
        >
          {(!phone || listsOpen) && (
            <>
              <div className="todo-smart-row">
                {SMART.map((s) => {
                  const isInboxDrop = s.id === "inbox";
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={`${!folderId && list === s.id ? "active" : ""}${isInboxDrop && inboxDropActive ? " drop-target" : ""}`}
                      onClick={() => {
                        setFolderId(null);
                        setList(s.id);
                        setListsOpen(false);
                      }}
                      onDragOver={
                        isInboxDrop
                          ? (e) => {
                              if (
                                !e.dataTransfer.types.includes(
                                  TASK_DRAG_MIME,
                                ) &&
                                !e.dataTransfer.types.includes("text/plain") &&
                                !draggingTaskId
                              )
                                return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect = "move";
                              setInboxDropActive(true);
                            }
                          : undefined
                      }
                      onDragLeave={
                        isInboxDrop
                          ? () => setInboxDropActive(false)
                          : undefined
                      }
                      onDrop={
                        isInboxDrop
                          ? (e) => {
                              e.preventDefault();
                              setInboxDropActive(false);
                              const taskId =
                                e.dataTransfer.getData(TASK_DRAG_MIME) ||
                                e.dataTransfer.getData("text/plain");
                              if (taskId) {
                                void moveTaskToFolder(
                                  taskId,
                                  inboxFolder?.id ?? null,
                                );
                              }
                            }
                          : undefined
                      }
                    >
                      {phone || compact ? s.shortLabel : s.label}
                    </button>
                  );
                })}
              </div>
              <div className="section-label">Folders</div>
              <FolderTree
                folders={folders}
                selectedId={folderId}
                maxFolderDepth={maxFolderDepth}
                onSelect={(id) => {
                  setFolderId(id);
                  setListsOpen(false);
                }}
                onCreate={(parentId) => void onCreateFolder(parentId)}
                onRename={(f) => void onRenameFolder(f)}
                onDelete={(f) => void onDeleteFolder(f)}
                onMove={(f, parentId) => void onMoveFolder(f, parentId)}
                onReorder={(updates) => void onReorderFolders(updates)}
                onDropTask={(taskId, destFolderId) =>
                  void moveTaskToFolder(taskId, destFolderId)
                }
              />
            </>
          )}
        </div>

        <div className="task-panel">
          <form
            className={`quick-add${phone ? " todo-add" : ""}`}
            onSubmit={(e) => void onQuickAdd(e)}
          >
            {phone && (
              <span className="todo-add-check" aria-hidden />
            )}
            <input
              className="input"
              placeholder="Add a task"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            {!phone && (
              <div className="quick-add-extras">
                <EstimatePresetDropdown
                  value={minutes}
                  presets={estimatePresets}
                  onSelect={(m) => setMinutes(String(m))}
                  onCustomChange={(v) => setMinutes(v)}
                  ariaLabel="Estimated minutes"
                  placeholder="60"
                />
                <input
                  className="input"
                  type="date"
                  title="Due date"
                  aria-label="Due date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
                <button
                  className="btn secondary"
                  type="button"
                  title="Due today"
                  aria-label="Due today"
                  disabled={dueDate === todayDateInputValue()}
                  onClick={() => setDueDate(todayDateInputValue())}
                >
                  Today
                </button>
                <button className="btn" type="submit">
                  Add
                </button>
              </div>
            )}
            {phone && (
              <button className="btn todo-add-btn" type="submit" aria-label="Add">
                +
              </button>
            )}
          </form>

          {!phone && (
            <input
              className="input search-field"
              placeholder="Search tasks…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          )}

          {tasks.length === 0 ? (
            <div className="empty">No tasks here yet.</div>
          ) : (
            <VirtualTaskList
              tasks={tasks}
              renderRow={(task) => {
                const dueLabel = formatDueDate(task.dueAt);
                const folderLabel = folderPathLabel(folders, task.folderId);
                const locationLabel = showLocationPath
                  ? taskLocationPathLabel(task, folders, projects)
                  : null;
                const accent = resolveTaskAccentColor(
                  task,
                  entityColors,
                  folders,
                );
                const generated = task.source === "generated";
                const canToggleComplete =
                  !generated ||
                  Boolean(task.manualOverride) ||
                  task.status === "completed";
                const isExpanded = expandedTaskIds.has(task.id);
                return (
                  <div className="task-row-container" key={task.id}>
                    <div
                      className={`task-row todo-card${draggingTaskId === task.id ? " is-dragging" : ""}${generated ? " is-generated" : ""}${accent ? " has-entity-color" : ""}`}
                      draggable={!phone}
                      onDragStart={(e) => onTaskDragStart(e, task)}
                      onDragEnd={onTaskDragEnd}
                      style={
                        accent
                          ? ({
                              ["--entity-color" as string]: accent,
                            } as CSSProperties)
                          : undefined
                      }
                      title={
                        phone
                          ? undefined
                          : "Drag onto a folder in the sidebar to move"
                      }
                    >
                      <button
                        type="button"
                        className={`check ${task.status === "completed" ? "done" : ""}`}
                        aria-label="Complete"
                        disabled={!canToggleComplete}
                        title={
                          canToggleComplete
                            ? undefined
                            : "Generated gates close via Franklin sync or override"
                        }
                        onClick={() => {
                          if (!canToggleComplete) return;
                          void toggleComplete.mutateAsync(task);
                        }}
                      />
                      <button
                        type="button"
                        className="todo-card-main"
                        onClick={() => setEditing(task)}
                      >
                        <div className="task-title">
                          {(franklinAreaActive || generated) && (
                            <span
                              className={`source-badge ${generated ? "generated" : "manual"}`}
                            >
                              {generated ? "generated" : "manual"}
                            </span>
                          )}
                          {task.title}
                          {!task.parentTaskId && (
                            <button
                              type="button"
                              className={`subtask-toggle${isExpanded ? " expanded" : ""}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpanded(task.id);
                              }}
                              title="Toggle subtasks"
                            >
                              <span className="chevron">▶</span>
                              {task.subtaskProgress ? (
                                <span
                                  className={`subtask-badge${
                                    task.subtaskProgress.completed ===
                                    task.subtaskProgress.total
                                      ? " all-done"
                                      : ""
                                  }`}
                                >
                                  {task.subtaskProgress.completed}/
                                  {task.subtaskProgress.total}
                                </span>
                              ) : (
                                <span
                                  className="task-meta"
                                  style={{ fontSize: "0.72rem" }}
                                >
                                  + subtask
                                </span>
                              )}
                            </button>
                          )}
                        </div>
                        {task.description?.trim() ? (
                          <div className="task-description-preview">
                            {descriptionPreview(task.description)}
                          </div>
                        ) : null}
                        <div className="task-meta">
                          {franklinAreaActive && task.blocker ? (
                            <span className="task-blocker">
                              {task.blocker}
                              {task.nextAction
                                ? ` → ${task.nextAction}`
                                : ""}
                              {dueLabel || task.estimatedMinutes || folderLabel !== "Inbox"
                                ? " · "
                                : ""}
                            </span>
                          ) : null}
                          {dueLabel ? (
                            <span
                              className={`due${isOverdue(task.dueAt) && isOpenTaskStatus(task.status) && !task.archived ? " overdue" : ""}`}
                            >
                              {dueLabel}
                            </span>
                          ) : (
                            task.estimatedMinutes
                              ? `${task.estimatedMinutes} min`
                              : null
                          )}
                          {!showLocationPath &&
                          !folderId &&
                          folderLabel !== "Inbox" ? (
                            <span className="task-folder-tag">
                              {dueLabel || task.estimatedMinutes ? " · " : ""}
                              {folderLabel}
                            </span>
                          ) : null}
                          {locationLabel ? (
                            <span className="task-location-path">
                              {(dueLabel ||
                                task.estimatedMinutes ||
                                (franklinAreaActive && task.blocker)
                                ? " · "
                                : "") + locationLabel}
                            </span>
                          ) : null}
                        </div>
                      </button>
                      {taskTimersEnabled && !task.archived && (
                        <button
                          className="btn ghost"
                          type="button"
                          disabled={timerBusyTaskId === task.id}
                          onClick={() => void toggleTaskTimer(task)}
                        >
                          {task.timerStartedAt ? "Stop timer" : "Start timer"}
                        </button>
                      )}
                      {!compact && (
                        <div className="row-actions">
                          <button
                            className="btn ghost"
                            type="button"
                            onClick={() => setEditing(task)}
                          >
                            Edit
                          </button>
                          {!task.archived && (
                            <button
                              className="btn ghost"
                              type="button"
                              onClick={() => void archiveTask.mutateAsync(task.id)}
                            >
                              Archive
                            </button>
                          )}
                          <button
                            className="btn ghost"
                            type="button"
                            onClick={() => void removeTask.mutateAsync(task.id)}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                    {isExpanded && (
                      <SubtaskTree
                        parentTask={task}
                        toggleComplete={toggleComplete}
                        onEditTask={(t) => setEditing(t)}
                      />
                    )}
                  </div>
                );
              }}
            />
          )}
        </div>
      </div>

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <form
            className="modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void saveEdit(e)}
          >
            <h3>Edit task</h3>
            <div className="form-grid">
              <div className="field">
                <label>Title</label>
                <input
                  className="input"
                  value={editing.title}
                  onChange={(e) =>
                    setEditing({ ...editing, title: e.target.value })
                  }
                />
              </div>
              <div className="field">
                <label>Description</label>
                <textarea
                  className="input"
                  rows={3}
                  value={editing.description ?? ""}
                  onChange={(e) =>
                    setEditing({ ...editing, description: e.target.value })
                  }
                />
              </div>
              <div className="form-grid two">
                <div className="field">
                  <label>Priority</label>
                  <select
                    className="select"
                    value={editing.priority}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        priority: Number(e.target.value) as 1 | 2 | 3 | 4,
                      })
                    }
                  >
                    <option value={1}>1 — Urgent</option>
                    <option value={2}>2 — High</option>
                    <option value={3}>3 — Medium</option>
                    <option value={4}>4 — Low</option>
                  </select>
                </div>
                <div className="field">
                  <label>Est. minutes</label>
                  <EstimatePresetDropdown
                    value={editing.estimatedMinutes}
                    presets={estimatePresets}
                    onSelect={(m) => setEditing({ ...editing, estimatedMinutes: m })}
                    onCustomChange={(v) =>
                      setEditing({
                        ...editing,
                        estimatedMinutes: v ? Number(v) : null,
                      })
                    }
                    small
                  />
                </div>
              </div>
              <div className="field">
                <label>Due date</label>
                <div className="field-row">
                  <input
                    className="input"
                    type="date"
                    value={toDateInputValue(editing.dueAt)}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        dueAt: fromDateInputValue(e.target.value),
                      })
                    }
                  />
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={
                      toDateInputValue(editing.dueAt) === todayDateInputValue()
                    }
                    onClick={() =>
                      setEditing({
                        ...editing,
                        dueAt: fromDateInputValue(todayDateInputValue()),
                      })
                    }
                  >
                    Today
                  </button>
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={!editing.dueAt}
                    onClick={() => setEditing({ ...editing, dueAt: null })}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="field">
                <label>Folder</label>
                <select
                  className="select"
                  value={
                    editing.folderId ??
                    inboxFolder?.id ??
                    ""
                  }
                  onChange={(e) => {
                    const value = e.target.value;
                    const nextId =
                      !value ||
                      (inboxFolder && value === inboxFolder.id)
                        ? inboxFolder?.id ?? null
                        : value;
                    setEditing({ ...editing, folderId: nextId });
                  }}
                >
                  <option value={inboxFolder?.id ?? ""}>Inbox</option>
                  {folderChoices.map((f) => (
                    <option key={f.id} value={f.id}>
                      {"\u00A0".repeat(Math.max(0, f.depth - 1) * 2)}
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>
                  {multipleRemindersEnabled
                    ? "Primary reminder (minutes before)"
                    : "Reminder (minutes before)"}
                </label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={editing.reminderMinutesBefore ?? ""}
                  placeholder="None"
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      reminderMinutesBefore: e.target.value
                        ? Number(e.target.value)
                        : null,
                    })
                  }
                />
              </div>
              {multipleRemindersEnabled && (
                <div className="field">
                  <label>Additional reminders</label>
                  {remindersQuery.data
                    ?.filter(
                      (reminder) =>
                        reminder.objectType === "task" &&
                        reminder.objectId === editing.id,
                    )
                    .map((reminder) => (
                      <div className="field-row" key={reminder.id}>
                        <span className="task-meta">
                          {reminder.minutesBefore} minutes before
                        </span>
                        <button
                          className="btn ghost"
                          type="button"
                          onClick={() =>
                            void removeReminder.mutateAsync(reminder.id)
                          }
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  <div className="field-row">
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={extraReminderMinutes}
                      aria-label="Additional reminder minutes before"
                      onChange={(e) => setExtraReminderMinutes(e.target.value)}
                    />
                    <button
                      className="btn secondary"
                      type="button"
                      disabled={!editing.dueAt || createReminder.isPending}
                      title={
                        editing.dueAt
                          ? undefined
                          : "Set a due date before adding reminders"
                      }
                      onClick={() => void addExtraReminder()}
                    >
                      Add
                    </button>
                  </div>
                  {!editing.dueAt && (
                    <p className="settings-field-hint">
                      Set a due date before adding reminders.
                    </p>
                  )}
                </div>
              )}
              <EditModalSubtasksSection
                task={editing}
                onEditTask={(t) => setEditing(t)}
              />
            </div>
            <div className="modal-actions">
              <button
                className="btn secondary"
                type="button"
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button className="btn" type="submit">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function SubtaskTree({
  parentTask,
  toggleComplete,
  onEditTask,
}: {
  parentTask: Task;
  toggleComplete: { mutateAsync: (task: Task) => Promise<void> };
  onEditTask: (task: Task) => void;
}) {
  const subtasksQuery = useSubtasksQuery(parentTask.id);
  const createTask = useCreateTaskMutation();
  const removeTask = useRemoveTaskMutation();
  const [newTitle, setNewTitle] = useState("");

  const subtasks = subtasksQuery.data ?? [];

  async function handleAddSubtask(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await createTask.mutateAsync({
      title: newTitle.trim(),
      parentTaskId: parentTask.id,
      folderId: parentTask.folderId,
      projectId: parentTask.projectId,
    });
    setNewTitle("");
  }

  return (
    <div className="subtask-list">
      {subtasks.map((st) => (
        <div className="subtask-row" key={st.id}>
          <button
            type="button"
            className={`check ${st.status === "completed" ? "done" : ""}`}
            aria-label="Complete subtask"
            onClick={() => void toggleComplete.mutateAsync(st)}
          />
          <span
            className={`subtask-title${st.status === "completed" ? " done" : ""}`}
            onClick={() => onEditTask(st)}
            style={{ cursor: "pointer" }}
          >
            {st.title}
          </span>
          <button
            type="button"
            className="btn ghost icon-only"
            title="Delete subtask"
            onClick={() => void removeTask.mutateAsync(st.id)}
          >
            ×
          </button>
        </div>
      ))}
      <form
        className="subtask-quick-add"
        onSubmit={(e) => void handleAddSubtask(e)}
      >
        <input
          className="input"
          placeholder="Add a subtask…"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <button
          className="btn secondary"
          type="submit"
          disabled={!newTitle.trim()}
        >
          Add
        </button>
      </form>
    </div>
  );
}

function EditModalSubtasksSection({
  task,
  onEditTask,
}: {
  task: Task;
  onEditTask: (task: Task) => void;
}) {
  const subtasksQuery = useSubtasksQuery(task.id);
  const createTask = useCreateTaskMutation();
  const removeTask = useRemoveTaskMutation();
  const toggleComplete = useToggleTaskCompleteMutation();
  const [title, setTitle] = useState("");

  const subtasks = subtasksQuery.data ?? [];

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await createTask.mutateAsync({
      title: title.trim(),
      parentTaskId: task.id,
      folderId: task.folderId,
      projectId: task.projectId,
    });
    setTitle("");
  }

  if (task.parentTaskId) return null;

  const completedCount = subtasks.filter((s) => s.status === "completed").length;

  return (
    <div className="subtasks-modal-section">
      <div className="subtasks-modal-header">
        <span>
          Subtasks ({completedCount}/{subtasks.length})
        </span>
      </div>
      {subtasks.length > 0 && (
        <div
          className="subtask-list"
          style={{ marginLeft: 0, paddingLeft: 0, borderLeft: 0 }}
        >
          {subtasks.map((st) => (
            <div className="subtask-row" key={st.id}>
              <button
                type="button"
                className={`check ${st.status === "completed" ? "done" : ""}`}
                aria-label="Complete subtask"
                onClick={() => void toggleComplete.mutateAsync(st)}
              />
              <span
                className={`subtask-title${st.status === "completed" ? " done" : ""}`}
                onClick={() => onEditTask(st)}
                style={{ cursor: "pointer" }}
              >
                {st.title}
              </span>
              <button
                type="button"
                className="btn ghost icon-only"
                title="Delete subtask"
                onClick={() => void removeTask.mutateAsync(st.id)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <form className="subtask-quick-add" onSubmit={(e) => void handleAdd(e)}>
        <input
          className="input"
          placeholder="Add subtask title…"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button
          className="btn secondary"
          type="submit"
          disabled={!title.trim()}
        >
          Add
        </button>
      </form>
    </div>
  );
}
