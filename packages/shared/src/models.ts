import { z } from "zod";
import {
  DEFAULT_ENABLED_MODULES,
  type EnabledModules,
  ToggleableModuleIdSchema,
} from "./modules";

export * from "./modules";

/** Priority: 1 = highest, 4 = lowest. */
export const PrioritySchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export type Priority = z.infer<typeof PrioritySchema>;

export const TaskStatusSchema = z.enum([
  "todo",
  "in_progress",
  "waiting",
  "completed",
  "cancelled",
]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

/** Open work statuses (not done / cancelled). */
export const OPEN_TASK_STATUSES: TaskStatus[] = [
  "todo",
  "in_progress",
  "waiting",
];

export function isOpenTaskStatus(status: string): boolean {
  return OPEN_TASK_STATUSES.includes(status as TaskStatus);
}

export const ProjectStatusSchema = z.enum([
  "planned",
  "active",
  "paused",
  "completed",
  "cancelled",
  "archived",
]);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const CalendarProviderKindSchema = z.enum([
  "local",
  "google",
  "microsoft",
]);
export type CalendarProviderKind = z.infer<typeof CalendarProviderKindSchema>;

export const AgentPermissionSchema = z.enum(["none", "read", "write"]);
export type AgentPermission = z.infer<typeof AgentPermissionSchema>;

export const PlanningBlockStatusSchema = z.enum([
  "scheduled",
  "completed",
  "cancelled",
]);
export type PlanningBlockStatus = z.infer<typeof PlanningBlockStatusSchema>;

export const ReminderObjectTypeSchema = z.enum([
  "task",
  "planning_block",
  "calendar_event",
  "project",
  "standalone",
]);
export type ReminderObjectType = z.infer<typeof ReminderObjectTypeSchema>;

export const UserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  avatarUrl: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type User = z.infer<typeof UserSchema>;

/** Default max folder nesting depth (root = depth 1). */
export const DEFAULT_MAX_FOLDER_DEPTH = 7;
export const DEFAULT_ESTIMATED_MINUTES = 60;
export const MIN_DEFAULT_ESTIMATED_MINUTES = 1;
export const MAX_DEFAULT_ESTIMATED_MINUTES = 24 * 60;

export const DEFAULT_TASK_ESTIMATE_PRESETS = [15, 30, 60, 120, 180] as const;
export const MIN_TASK_ESTIMATE_PRESET = 5;
export const MAX_TASK_ESTIMATE_PRESET = 24 * 60;
export const MIN_TASK_PRESETS = 1;
export const MAX_TASK_PRESETS = 8;

export const TaskEstimatePresetsSchema = z
  .array(z.number().int().min(MIN_TASK_ESTIMATE_PRESET).max(MAX_TASK_ESTIMATE_PRESET))
  .min(MIN_TASK_PRESETS)
  .max(MAX_TASK_PRESETS);

export function normalizeTaskEstimatePresets(
  input: unknown,
): number[] {
  const parsed = TaskEstimatePresetsSchema.safeParse(input);
  if (parsed.success) {
    // dedupe + sort
    return [...new Set(parsed.data)].sort((a, b) => a - b);
  }
  return [...DEFAULT_TASK_ESTIMATE_PRESETS];
}

export function formatEstimatePresetLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}
/** Minimum remaining minutes to keep a task on the unscheduled list / place a block. */
export const PLANNING_SNAP_MINUTES = 15;
export const MIN_MAX_FOLDER_DEPTH = 1;
export const MAX_MAX_FOLDER_DEPTH = 20;

export const KanbanColumnPrefsSchema = z.object({
  id: z.string(),
  status: TaskStatusSchema,
  label: z.string(),
  wipLimit: z.number().int().positive().nullable().optional(),
  sortOrder: z.number().int(),
});
export type KanbanColumnPrefs = z.infer<typeof KanbanColumnPrefsSchema>;

export const KanbanPrefsSchema = z.object({
  columns: z.array(KanbanColumnPrefsSchema).optional(),
});
export type KanbanPrefs = z.infer<typeof KanbanPrefsSchema>;

export const DEFAULT_TIMELINE_SCROLL_HOUR = 8;

export const SchedulingPrefsSchema = z.object({
  workdayStartHour: z.number().int().min(0).max(23).optional(),
  workdayEndHour: z.number().int().min(1).max(24).optional(),
  daysAhead: z.number().int().min(1).max(21).optional(),
  defaultEstimateMinutes: z.number().int().min(15).max(480).optional(),
  /** Hour (0–23) the Calendar/Planner day grid scrolls to on open. Default 8. */
  timelineScrollHour: z.number().int().min(0).max(23).optional(),
});
export type SchedulingPrefs = z.infer<typeof SchedulingPrefsSchema>;

/** Folder/project accent colors for tasks and planning blocks. */
export const EntityTaskColorsSchema = z.object({
  folders: z.record(z.string(), z.string()).default({}),
  projects: z.record(z.string(), z.string()).default({}),
});
export type EntityTaskColors = z.infer<typeof EntityTaskColorsSchema>;

/**
 * Cross-device UI preferences (formerly localStorage-only).
 * Stored on the user account as JSON.
 */
export const UiPrefsSchema = z.object({
  theme: z.enum(["system", "light", "dark"]).optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(),
  calendarMinorPerHour: z
    .union([
      z.literal(0),
      z.literal(2),
      z.literal(4),
      z.literal(6),
      z.literal(12),
    ])
    .optional(),
  showCalendarSources: z.boolean().optional(),
  showBlockTime: z.boolean().optional(),
  showTaskLocationPath: z.boolean().optional(),
  folderIncludeDescendants: z.boolean().optional(),
  entityTaskColors: EntityTaskColorsSchema.optional(),
  navOrder: z.array(z.string()).optional(),
  navReorderEnabled: z.boolean().optional(),
  showFlashcardNavBadge: z.boolean().optional(),
  /** Global Quick Add (FAB + N/R shortcuts, Task/Reminder tabs). Default on. Phone: drag up-right = task, up-left = reminder. */
  showQuickAddFab: z.boolean().optional(),
  calendarZoom: z.number().int().min(0).max(3).optional(),
  ttsRate: z.number().min(0.5).max(2).optional(),
  ttsLang: z.string().min(2).max(32).optional(),
  /** Write a Markdown snapshot to a chosen folder when the app is open. */
  backupAuto: z.boolean().optional(),
  /** Hours between automatic local backups (default 24). */
  backupIntervalHours: z.number().int().min(1).max(168).optional(),
  backupNotes: z.boolean().optional(),
  backupTasks: z.boolean().optional(),
  backupEvents: z.boolean().optional(),
  backupFlashcards: z.boolean().optional(),
  /**
   * Where the Exit fullscreen chip sits. Default bottom — Excalidraw already
   * uses the top edge.
   */
  fullscreenExit: z
    .enum(["bottom", "left", "right", "top-left", "top-right", "top-center"])
    .optional(),
  /** Global search includes completed tasks. Default off. */
  searchIncludeCompleted: z.boolean().optional(),
  /** Global search includes trashed tasks. Default off. */
  searchIncludeDeleted: z.boolean().optional(),
});
export type UiPrefs = z.infer<typeof UiPrefsSchema>;

/** 0–255 channel for custom theme colors. */
export const RgbSchema = z.object({
  r: z.number().int().min(0).max(255),
  g: z.number().int().min(0).max(255),
  b: z.number().int().min(0).max(255),
});
export type Rgb = z.infer<typeof RgbSchema>;

/** One saved custom palette per user (RGB channels). */
export const ColorPalettePresetSchema = z.object({
  enabled: z.boolean(),
  accent: RgbSchema,
  background: RgbSchema,
  text: RgbSchema,
  panel: RgbSchema,
  sidebar: RgbSchema,
});
export type ColorPalettePreset = z.infer<typeof ColorPalettePresetSchema>;

export const UserSettingsSchema = z.object({
  maxFolderDepth: z
    .number()
    .int()
    .min(MIN_MAX_FOLDER_DEPTH)
    .max(MAX_MAX_FOLDER_DEPTH),
  defaultEstimatedMinutes: z
    .number()
    .int()
    .min(MIN_DEFAULT_ESTIMATED_MINUTES)
    .max(MAX_DEFAULT_ESTIMATED_MINUTES)
    .default(DEFAULT_ESTIMATED_MINUTES),
  taskEstimatePresets: TaskEstimatePresetsSchema.default([
    ...DEFAULT_TASK_ESTIMATE_PRESETS,
  ]),
  enabledModules: z.record(ToggleableModuleIdSchema, z.boolean()),
  kanbanPrefs: KanbanPrefsSchema.nullable().optional(),
  schedulingPrefs: SchedulingPrefsSchema.nullable().optional(),
  colorPalette: ColorPalettePresetSchema.nullable().optional(),
  uiPrefs: UiPrefsSchema.nullable().optional(),
});
export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const UpdateUserSettingsInputSchema = z.object({
  maxFolderDepth: z
    .number()
    .int()
    .min(MIN_MAX_FOLDER_DEPTH)
    .max(MAX_MAX_FOLDER_DEPTH)
    .optional(),
  defaultEstimatedMinutes: z
    .number()
    .int()
    .min(MIN_DEFAULT_ESTIMATED_MINUTES)
    .max(MAX_DEFAULT_ESTIMATED_MINUTES)
    .optional(),
  taskEstimatePresets: TaskEstimatePresetsSchema.optional(),
  enabledModules: z
    .record(ToggleableModuleIdSchema, z.boolean())
    .optional(),
  kanbanPrefs: KanbanPrefsSchema.nullable().optional(),
  schedulingPrefs: SchedulingPrefsSchema.nullable().optional(),
  colorPalette: ColorPalettePresetSchema.nullable().optional(),
  uiPrefs: UiPrefsSchema.nullable().optional(),
});
export type UpdateUserSettingsInput = z.infer<
  typeof UpdateUserSettingsInputSchema
>;

export { DEFAULT_ENABLED_MODULES };
export type { EnabledModules };

export const ExternalAccountSchema = z.object({
  id: z.string(),
  userId: z.string(),
  provider: CalendarProviderKindSchema,
  externalUserId: z.string().nullable(),
  email: z.string().nullable(),
  accessToken: z.string().nullable().optional(),
  refreshToken: z.string().nullable().optional(),
  tokenExpiresAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ExternalAccount = z.infer<typeof ExternalAccountSchema>;

export const FolderKindSchema = z.enum(["task", "note", "learn"]);
export type FolderKind = z.infer<typeof FolderKindSchema>;

export const FolderSchema = z.object({
  id: z.string(),
  userId: z.string(),
  parentId: z.string().nullable(),
  name: z.string().min(1),
  kind: FolderKindSchema,
  sortOrder: z.number(),
  isInbox: z.boolean(),
  /** JSON blob for kind-specific data (Learn: level label, attached PDF, pinned page). */
  meta: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Folder = z.infer<typeof FolderSchema>;

export const GoalStatusSchema = z.enum([
  "active",
  "paused",
  "completed",
  "cancelled",
]);
export type GoalStatus = z.infer<typeof GoalStatusSchema>;

/** Life area kinds — Personal + Jobs + Franklin engineering + custom. */
export const ContextKindSchema = z.enum([
  "personal",
  "job",
  "custom",
  "franklin",
]);
export type ContextKind = z.infer<typeof ContextKindSchema>;

export const ContextSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string().min(1),
  kind: ContextKindSchema,
  color: z.string().nullable(),
  sortOrder: z.number().int(),
  archived: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Context = z.infer<typeof ContextSchema>;

export const GoalSchema = z.object({
  id: z.string(),
  userId: z.string(),
  contextId: z.string().nullable().optional().default(null),
  name: z.string().min(1),
  description: z.string().nullable(),
  status: GoalStatusSchema,
  targetDate: z.string().nullable(),
  archived: z.boolean(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Goal = z.infer<typeof GoalSchema>;

export const TaskSourceSchema = z.enum(["generated", "manual"]);
export type TaskSource = z.infer<typeof TaskSourceSchema>;

/** Spec states for Franklin-generated work (maps onto Task.status for lists). */
export const FranklinTaskStateSchema = z.enum([
  "open",
  "blocked",
  "done",
  "stale",
]);
export type FranklinTaskState = z.infer<typeof FranklinTaskStateSchema>;

export const DEFAULT_FRANKLIN_ENDPOINT = "http://localhost:8788";

export type Task = {
  id: string;
  userId: string;
  projectId: string | null;
  folderId: string | null;
  parentTaskId: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  timerStartedAt?: string | null;
  assigneeUserId?: string | null;
  dueAt: string | null;
  earliestStart: string | null;
  reminderMinutesBefore: number | null;
  sortOrder: number;
  archived: boolean;
  completedAt: string | null;
  archivedAt: string | null;
  deletedAt?: string | null;
  source: TaskSource;
  gateId?: string | null;
  blocker?: string | null;
  nextAction?: string | null;
  acceptance?: string | null;
  evidence?: string | null;
  closedBy?: string | null;
  manualOverride?: boolean;
  manualOverrideReason?: string | null;
  franklinState?: FranklinTaskState | null;
  subtaskProgress?: {
    total: number;
    completed: number;
  };
  subtasks?: Task[];
  /** Sum of non-cancelled planning-block durations (scheduled + completed). */
  scheduledMinutes?: number;
  /** max(0, budget − scheduledMinutes). Budget is estimatedMinutes or the user default. */
  remainingMinutes?: number;
  createdAt: string;
  updatedAt: string;
};

export const TaskSchema: z.ZodType<Task, z.ZodTypeDef, any> = z.lazy(() =>
  z.object({
    id: z.string(),
    userId: z.string(),
    projectId: z.string().nullable(),
    folderId: z.string().nullable(),
    parentTaskId: z.string().nullable(),
    title: z.string().min(1),
    description: z.string().nullable(),
    status: TaskStatusSchema,
    priority: PrioritySchema,
    estimatedMinutes: z.number().int().positive().nullable(),
    actualMinutes: z.number().int().nonnegative().nullable().default(0),
    timerStartedAt: z.string().nullable().optional().default(null),
    assigneeUserId: z.string().nullable().optional().default(null),
    dueAt: z.string().nullable(),
    earliestStart: z.string().nullable(),
    reminderMinutesBefore: z.number().int().nonnegative().nullable(),
    sortOrder: z.number(),
    archived: z.boolean(),
    completedAt: z.string().nullable(),
    archivedAt: z.string().nullable(),
    deletedAt: z.string().nullable().optional().default(null),
    source: TaskSourceSchema.default("manual"),
    gateId: z.string().nullable().optional().default(null),
    blocker: z.string().nullable().optional().default(null),
    nextAction: z.string().nullable().optional().default(null),
    acceptance: z.string().nullable().optional().default(null),
    evidence: z.string().nullable().optional().default(null),
    closedBy: z.string().nullable().optional().default(null),
    manualOverride: z.boolean().optional().default(false),
    manualOverrideReason: z.string().nullable().optional().default(null),
    franklinState: FranklinTaskStateSchema.nullable().optional().default(null),
    subtaskProgress: z
      .object({
        total: z.number(),
        completed: z.number(),
      })
      .optional(),
    subtasks: z.array(TaskSchema).optional(),
    scheduledMinutes: z.number().int().nonnegative().optional(),
    remainingMinutes: z.number().int().nonnegative().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
);

export const ProjectSchema = z.object({
  id: z.string(),
  userId: z.string(),
  folderId: z.string().nullable(),
  goalId: z.string().nullable().optional().default(null),
  contextId: z.string().nullable().optional().default(null),
  name: z.string().min(1),
  description: z.string().nullable(),
  status: ProjectStatusSchema,
  priority: PrioritySchema,
  startDate: z.string().nullable(),
  targetDate: z.string().nullable(),
  shareToken: z.string().nullable().optional().default(null),
  franklinDesignId: z.string().nullable().optional().default(null),
  franklinEndpoint: z.string().nullable().optional().default(null),
  franklinLastSyncAt: z.string().nullable().optional().default(null),
  franklinLastDigest: z.string().nullable().optional().default(null),
  franklinFabReady: z.boolean().nullable().optional().default(null),
  franklinAcceptance: z.string().nullable().optional().default(null),
  archived: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const NoteSchema = z.object({
  id: z.string(),
  userId: z.string(),
  projectId: z.string().nullable(),
  folderId: z.string().nullable(),
  notebookId: z.string().nullable(),
  sectionId: z.string().nullable(),
  title: z.string().min(1),
  content: z.string(),
  contentFormat: z.enum(["markdown", "html", "excalidraw", "canvas"]),
  color: z.string().nullable(),
  pinned: z.boolean(),
  sortOrder: z.number().int(),
  /** OneNote-style subpage indent: 0 = page, 1 = subpage, 2 = sub-subpage. */
  pageLevel: z.number().int().min(0).max(2).optional(),
  archived: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Note = z.infer<typeof NoteSchema>;

export const NotebookSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string().min(1),
  color: z.string(),
  sortOrder: z.number().int(),
  archived: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Notebook = z.infer<typeof NotebookSchema>;

export const NoteSectionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  notebookId: z.string(),
  name: z.string().min(1),
  color: z.string().nullable(),
  sortOrder: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type NoteSection = z.infer<typeof NoteSectionSchema>;

export const NoteLinkSchema = z.object({
  id: z.string(),
  userId: z.string(),
  sourceNoteId: z.string(),
  targetNoteId: z.string().nullable(),
  targetTitle: z.string(),
  createdAt: z.string(),
});
export type NoteLink = z.infer<typeof NoteLinkSchema>;

export const TaskNoteLinkSchema = z.object({
  id: z.string(),
  userId: z.string(),
  taskId: z.string(),
  noteId: z.string(),
  createdAt: z.string(),
});
export type TaskNoteLink = z.infer<typeof TaskNoteLinkSchema>;

export const CalendarSchema = z.object({
  id: z.string(),
  userId: z.string(),
  externalAccountId: z.string().nullable(),
  provider: CalendarProviderKindSchema,
  name: z.string(),
  color: z.string(),
  externalCalendarId: z.string().nullable(),
  isPrimary: z.boolean(),
  isPlanning: z.boolean(),
  isVisible: z.boolean(),
  humanPermission: AgentPermissionSchema,
  agentPermission: AgentPermissionSchema,
  syncToken: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Calendar = z.infer<typeof CalendarSchema>;

export const CalendarEventSchema = z.object({
  id: z.string(),
  userId: z.string(),
  calendarId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  meetingUrl: z.string().nullable(),
  startTime: z.string(),
  endTime: z.string(),
  timezone: z.string().nullable(),
  allDay: z.boolean(),
  recurrenceRule: z.string().nullable(),
  recurrenceParentId: z.string().nullable(),
  status: z.string().nullable(),
  externalEventId: z.string().nullable(),
  externalUpdatedAt: z.string().nullable(),
  syncHash: z.string().nullable(),
  deletedAt: z.string().nullable().optional().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

export const PlanningBlockSchema = z.object({
  id: z.string(),
  userId: z.string(),
  taskId: z.string(),
  calendarId: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  externalEventId: z.string().nullable(),
  status: PlanningBlockStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PlanningBlock = z.infer<typeof PlanningBlockSchema>;

export const ReminderSchema = z.object({
  id: z.string(),
  userId: z.string(),
  objectType: ReminderObjectTypeSchema,
  objectId: z.string(),
  /** Standalone reminder label (when objectType is standalone). */
  title: z.string().nullable().optional(),
  /** Legacy convenience fields (optional). */
  taskId: z.string().nullable().optional(),
  planningBlockId: z.string().nullable().optional(),
  triggerType: z.enum(["exact", "offset"]).default("exact"),
  fireAt: z.string(),
  minutesBefore: z.number().int().nonnegative(),
  snoozedUntil: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Optional filing into a task folder (standalone reminders). */
  folderId: z.string().nullable().optional(),
  /** Resolved at read time — the task/event/project this reminder is for. */
  targetTitle: z.string().optional(),
  targetKind: z.enum(["task", "event", "project", "reminder"]).optional(),
});
export type Reminder = z.infer<typeof ReminderSchema>;

export const DeviceSchema = z.object({
  id: z.string(),
  userId: z.string(),
  platform: z.enum(["web", "ubuntu", "android", "ios"]),
  pushToken: z.string().nullable(),
  name: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Device = z.infer<typeof DeviceSchema>;

export const SmartListIdSchema = z.enum([
  "inbox",
  "today",
  "upcoming",
  "unscheduled",
  "completed",
  "archive",
]);
export type SmartListId = z.infer<typeof SmartListIdSchema>;

export const CreateTaskInputSchema = z.object({
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  /** @deprecated use description */
  notes: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  parentTaskId: z.string().nullable().optional(),
  priority: PrioritySchema.optional(),
  status: TaskStatusSchema.optional(),
  estimatedMinutes: z.number().int().positive().nullable().optional(),
  actualMinutes: z.number().int().nonnegative().nullable().optional(),
  assigneeUserId: z.string().nullable().optional(),
  dueAt: z.string().nullable().optional(),
  earliestStart: z.string().nullable().optional(),
  reminderMinutesBefore: z.number().int().nonnegative().nullable().optional(),
  source: TaskSourceSchema.optional(),
  gateId: z.string().nullable().optional(),
  blocker: z.string().nullable().optional(),
  nextAction: z.string().nullable().optional(),
  acceptance: z.string().nullable().optional(),
  franklinState: FranklinTaskStateSchema.nullable().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInputSchema>;

export const UpdateTaskInputSchema = CreateTaskInputSchema.partial().extend({
  status: TaskStatusSchema.optional(),
  sortOrder: z.number().optional(),
  archived: z.boolean().optional(),
  timerStartedAt: z.string().nullable().optional(),
  evidence: z.string().nullable().optional(),
  closedBy: z.string().nullable().optional(),
  manualOverride: z.boolean().optional(),
  manualOverrideReason: z.string().nullable().optional(),
});
export type UpdateTaskInput = z.infer<typeof UpdateTaskInputSchema>;

export const OverrideFranklinTaskInputSchema = z.object({
  reason: z.string().min(1),
});
export type OverrideFranklinTaskInput = z.infer<
  typeof OverrideFranklinTaskInputSchema
>;

export const CreateFolderInputSchema = z.object({
  name: z.string().min(1),
  parentId: z.string().nullable().optional(),
  kind: FolderKindSchema.optional(),
  meta: z.string().max(20000).nullable().optional(),
});
export type CreateFolderInput = z.infer<typeof CreateFolderInputSchema>;

export const UpdateFolderInputSchema = z.object({
  name: z.string().min(1).optional(),
  parentId: z.string().nullable().optional(),
  sortOrder: z.number().optional(),
  meta: z.string().max(20000).nullable().optional(),
});
export type UpdateFolderInput = z.infer<typeof UpdateFolderInputSchema>;

export const CreateProjectInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
  goalId: z.string().nullable().optional(),
  contextId: z.string().nullable().optional(),
  status: ProjectStatusSchema.optional(),
  priority: PrioritySchema.optional(),
  startDate: z.string().nullable().optional(),
  targetDate: z.string().nullable().optional(),
  franklinDesignId: z.string().nullable().optional(),
  franklinEndpoint: z.string().nullable().optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const UpdateProjectInputSchema = CreateProjectInputSchema.partial().extend({
  archived: z.boolean().optional(),
  shareToken: z.string().nullable().optional(),
  franklinLastSyncAt: z.string().nullable().optional(),
  franklinLastDigest: z.string().nullable().optional(),
  franklinFabReady: z.boolean().nullable().optional(),
  franklinAcceptance: z.string().nullable().optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectInputSchema>;

export const FranklinGateSchema = z.object({
  id: z.string(),
  passed: z.boolean(),
  detail: z.string().nullable().optional(),
  causes: z.array(z.string()).optional(),
  recovery: z.array(z.string()).optional(),
  vacuous: z.boolean().optional(),
});
export type FranklinGate = z.infer<typeof FranklinGateSchema>;

export const FranklinGatesSnapshotSchema = z.object({
  fab_ready: z.boolean().optional(),
  fabReady: z.boolean().optional(),
  digest: z.string().nullable().optional(),
  acceptance: z.string().nullable().optional(),
  gates: z.array(FranklinGateSchema).optional(),
  failing: z.array(z.string()).optional(),
  vacuous: z.array(z.string()).optional(),
});
export type FranklinGatesSnapshot = z.infer<typeof FranklinGatesSnapshotSchema>;

export const SyncFranklinProjectInputSchema = z.object({
  /** Optional snapshot — when omitted, the API fetches from franklinEndpoint. */
  snapshot: FranklinGatesSnapshotSchema.optional(),
  force: z.boolean().optional(),
});
export type SyncFranklinProjectInput = z.infer<
  typeof SyncFranklinProjectInputSchema
>;

export const CreateGoalInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  contextId: z.string().nullable().optional(),
  status: GoalStatusSchema.optional(),
  targetDate: z.string().nullable().optional(),
});
export type CreateGoalInput = z.infer<typeof CreateGoalInputSchema>;

export const UpdateGoalInputSchema = CreateGoalInputSchema.partial().extend({
  archived: z.boolean().optional(),
});
export type UpdateGoalInput = z.infer<typeof UpdateGoalInputSchema>;

export const CreateContextInputSchema = z.object({
  name: z.string().min(1),
  kind: ContextKindSchema.optional(),
  color: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});
export type CreateContextInput = z.infer<typeof CreateContextInputSchema>;

export const UpdateContextInputSchema = CreateContextInputSchema.partial().extend({
  archived: z.boolean().optional(),
});
export type UpdateContextInput = z.infer<typeof UpdateContextInputSchema>;

export const TimeEntrySchema = z.object({
  id: z.string(),
  userId: z.string(),
  taskId: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  minutes: z.number().int().nonnegative(),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TimeEntry = z.infer<typeof TimeEntrySchema>;

export const TaskDependencySchema = z.object({
  id: z.string(),
  userId: z.string(),
  predecessorId: z.string(),
  successorId: z.string(),
  createdAt: z.string(),
});
export type TaskDependency = z.infer<typeof TaskDependencySchema>;

export const NoteTagSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string().min(1),
  color: z.string().nullable(),
  createdAt: z.string(),
});
export type NoteTag = z.infer<typeof NoteTagSchema>;

export const CreateNoteTagInputSchema = z.object({
  name: z.string().min(1),
  color: z.string().nullable().optional(),
});
export type CreateNoteTagInput = z.infer<typeof CreateNoteTagInputSchema>;

export const UpdateNoteTagInputSchema = CreateNoteTagInputSchema.partial();
export type UpdateNoteTagInput = z.infer<typeof UpdateNoteTagInputSchema>;

export const AnalyticsSummarySchema = z.object({
  tasksOpen: z.number().int(),
  tasksCompleted: z.number().int(),
  tasksCompletedThisWeek: z.number().int(),
  projectsActive: z.number().int(),
  goalsActive: z.number().int(),
  plannedMinutesThisWeek: z.number().int(),
  actualMinutesThisWeek: z.number().int(),
  estimatedMinutesOpen: z.number().int(),
  completionRate: z.number(),
  streakDays: z.number().int().optional().default(0),
  rangeStart: z.string().optional(),
  rangeEnd: z.string().optional(),
  byStatus: z.record(z.string(), z.number().int()),
  completionsByDay: z.array(
    z.object({ date: z.string(), count: z.number().int() }),
  ),
  plannedVsActualByDay: z
    .array(
      z.object({
        date: z.string(),
        plannedMinutes: z.number().int(),
        actualMinutes: z.number().int(),
      }),
    )
    .optional()
    .default([]),
});
export type AnalyticsSummary = z.infer<typeof AnalyticsSummarySchema>;

export const ScheduleSuggestionSchema = z.object({
  taskId: z.string(),
  title: z.string(),
  estimatedMinutes: z.number().int(),
  startTime: z.string(),
  endTime: z.string(),
  reason: z.string(),
});
export type ScheduleSuggestion = z.infer<typeof ScheduleSuggestionSchema>;

export const GoalProgressSchema = z.object({
  goalId: z.string(),
  projectCount: z.number().int(),
  projectsCompleted: z.number().int(),
  tasksTotal: z.number().int(),
  tasksCompleted: z.number().int(),
  progress: z.number(),
});
export type GoalProgress = z.infer<typeof GoalProgressSchema>;

export const CreateNoteInputSchema = z.object({
  title: z.string().min(1),
  content: z.string().optional(),
  contentFormat: z.enum(["markdown", "html", "excalidraw", "canvas"]).optional(),
  pageLevel: z.number().int().min(0).max(2).optional(),
  projectId: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
  notebookId: z.string().nullable().optional(),
  sectionId: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  tagIds: z.array(z.string()).optional(),
});
export type CreateNoteInput = z.infer<typeof CreateNoteInputSchema>;

export const UpdateNoteInputSchema = CreateNoteInputSchema.partial().extend({
  archived: z.boolean().optional(),
});
export type UpdateNoteInput = z.infer<typeof UpdateNoteInputSchema>;

export const CreateNotebookInputSchema = z.object({
  name: z.string().min(1),
  color: z.string().optional(),
  sortOrder: z.number().int().optional(),
});
export type CreateNotebookInput = z.infer<typeof CreateNotebookInputSchema>;

export const UpdateNotebookInputSchema = CreateNotebookInputSchema.partial().extend({
  archived: z.boolean().optional(),
});
export type UpdateNotebookInput = z.infer<typeof UpdateNotebookInputSchema>;

export const CreateNoteSectionInputSchema = z.object({
  notebookId: z.string(),
  name: z.string().min(1),
  color: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});
export type CreateNoteSectionInput = z.infer<typeof CreateNoteSectionInputSchema>;

export const UpdateNoteSectionInputSchema = z.object({
  name: z.string().min(1).optional(),
  color: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
  notebookId: z.string().optional(),
});
export type UpdateNoteSectionInput = z.infer<typeof UpdateNoteSectionInputSchema>;

export const CreateEventInputSchema = z.object({
  calendarId: z.string(),
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  startTime: z.string(),
  endTime: z.string(),
  allDay: z.boolean().optional(),
  location: z.string().nullable().optional(),
  meetingUrl: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
});
export type CreateEventInput = z.infer<typeof CreateEventInputSchema>;

export const UpdateEventInputSchema = CreateEventInputSchema.partial();
export type UpdateEventInput = z.infer<typeof UpdateEventInputSchema>;

export const CreatePlanningBlockInputSchema = z.object({
  taskId: z.string(),
  calendarId: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  reminderMinutesBefore: z.number().int().nonnegative().nullable().optional(),
});
export type CreatePlanningBlockInput = z.infer<
  typeof CreatePlanningBlockInputSchema
>;

export const UpdatePlanningBlockInputSchema = z.object({
  calendarId: z.string().optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  status: PlanningBlockStatusSchema.optional(),
  reminderMinutesBefore: z.number().int().nonnegative().nullable().optional(),
});
export type UpdatePlanningBlockInput = z.infer<
  typeof UpdatePlanningBlockInputSchema
>;

export const CreateReminderInputSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  objectType: ReminderObjectTypeSchema.optional(),
  objectId: z.string().optional(),
  taskId: z.string().nullable().optional(),
  planningBlockId: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
  fireAt: z.string(),
  minutesBefore: z.number().int().nonnegative().optional().default(0),
  triggerType: z.enum(["exact", "offset"]).optional(),
});
export type CreateReminderInput = z.infer<typeof CreateReminderInputSchema>;

export const UpdateReminderInputSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  fireAt: z.string().optional(),
  minutesBefore: z.number().int().nonnegative().optional(),
  deliveredAt: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
});
export type UpdateReminderInput = z.infer<typeof UpdateReminderInputSchema>;

export const SnoozeReminderInputSchema = z.object({
  until: z.string().optional(),
  minutes: z.number().int().positive().optional(),
  preset: z
    .enum(["5m", "10m", "30m", "1h", "tomorrow", "custom"])
    .optional(),
});
export type SnoozeReminderInput = z.infer<typeof SnoozeReminderInputSchema>;

export const SearchResultSchema = z.object({
  type: z.enum([
    "project",
    "task",
    "note",
    "folder",
    "event",
    "planning_block",
    "setting",
    "help",
  ]),
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  href: z.string(),
});
export type SearchResult = z.infer<typeof SearchResultSchema>;

/** Flashcards (optional module) */

export const FlashcardLanguageSchema = z.enum([
  "en-US",
  "es-ES",
  "fr-FR",
  "de-DE",
  "it-IT",
  "pt-BR",
  "zh-CN",
  "ja-JP",
  "ko-KR",
  "ar-SA",
  "he-IL",
  "hi-IN",
  "ru-RU",
]);
export type FlashcardLanguage = z.infer<typeof FlashcardLanguageSchema>;

export const FLASHCARD_LANGUAGES: {
  id: FlashcardLanguage;
  label: string;
}[] = [
  { id: "en-US", label: "English" },
  { id: "es-ES", label: "Spanish" },
  { id: "fr-FR", label: "French" },
  { id: "de-DE", label: "German" },
  { id: "it-IT", label: "Italian" },
  { id: "pt-BR", label: "Portuguese" },
  { id: "zh-CN", label: "Chinese" },
  { id: "ja-JP", label: "Japanese" },
  { id: "ko-KR", label: "Korean" },
  { id: "ar-SA", label: "Arabic" },
  { id: "he-IL", label: "Hebrew" },
  { id: "hi-IN", label: "Hindi" },
  { id: "ru-RU", label: "Russian" },
];

export const FlashcardCardTypeSchema = z.enum(["basic", "cloze"]);
export type FlashcardCardType = z.infer<typeof FlashcardCardTypeSchema>;

export const FlashcardReviewGradeSchema = z.enum([
  "again",
  "hard",
  "good",
  "easy",
]);
export type FlashcardReviewGrade = z.infer<typeof FlashcardReviewGradeSchema>;

export const FlashcardDeckSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string().min(1),
  language: FlashcardLanguageSchema,
  noteId: z.string().nullable(),
  folderId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type FlashcardDeck = z.infer<typeof FlashcardDeckSchema>;

export const FlashcardSchema = z.object({
  id: z.string(),
  userId: z.string(),
  deckId: z.string(),
  noteId: z.string().nullable(),
  cardType: FlashcardCardTypeSchema,
  front: z.string(),
  back: z.string(),
  clozeText: z.string().nullable(),
  language: FlashcardLanguageSchema.nullable(),
  easeFactor: z.number(),
  intervalDays: z.number(),
  repetitions: z.number().int(),
  dueAt: z.string(),
  lastReviewedAt: z.string().nullable(),
  suspended: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Flashcard = z.infer<typeof FlashcardSchema>;

export const CreateFlashcardDeckInputSchema = z.object({
  name: z.string().min(1).max(200),
  language: FlashcardLanguageSchema.optional(),
  noteId: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
});
export type CreateFlashcardDeckInput = z.infer<
  typeof CreateFlashcardDeckInputSchema
>;

export const UpdateFlashcardDeckInputSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  language: FlashcardLanguageSchema.optional(),
  noteId: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
});
export type UpdateFlashcardDeckInput = z.infer<
  typeof UpdateFlashcardDeckInputSchema
>;

export const CreateFlashcardInputSchema = z.object({
  deckId: z.string().optional(),
  deckName: z.string().min(1).max(200).optional(),
  noteId: z.string().nullable().optional(),
  cardType: FlashcardCardTypeSchema.optional(),
  front: z.string().min(1).max(8000),
  back: z.string().max(8000).optional(),
  clozeText: z.string().max(8000).optional(),
  language: FlashcardLanguageSchema.nullable().optional(),
});
export type CreateFlashcardInput = z.infer<typeof CreateFlashcardInputSchema>;

export const UpdateFlashcardInputSchema = z.object({
  deckId: z.string().optional(),
  noteId: z.string().nullable().optional(),
  cardType: FlashcardCardTypeSchema.optional(),
  front: z.string().min(1).max(8000).optional(),
  back: z.string().max(8000).optional(),
  clozeText: z.string().max(8000).nullable().optional(),
  language: FlashcardLanguageSchema.nullable().optional(),
  suspended: z.boolean().optional(),
});
export type UpdateFlashcardInput = z.infer<typeof UpdateFlashcardInputSchema>;

export const ReviewFlashcardInputSchema = z.object({
  grade: FlashcardReviewGradeSchema,
});
export type ReviewFlashcardInput = z.infer<typeof ReviewFlashcardInputSchema>;

export const FlashcardTtsInputSchema = z.object({
  text: z.string().min(1).max(5000),
  language: FlashcardLanguageSchema,
  rate: z.number().min(0.5).max(2).optional(),
});
export type FlashcardTtsInput = z.infer<typeof FlashcardTtsInputSchema>;

/** Light script detection; manual language always wins in the UI. */
export function detectFlashcardLanguage(text: string): FlashcardLanguage {
  const sample = text.slice(0, 400);
  if (/[\u3040-\u30ff]/.test(sample)) return "ja-JP";
  if (/[\uac00-\ud7af]/.test(sample)) return "ko-KR";
  if (/[\u4e00-\u9fff]/.test(sample)) return "zh-CN";
  // Hebrew before Arabic — ranges are adjacent but distinct.
  if (/[\u0590-\u05ff]/.test(sample)) return "he-IL";
  if (/[\u0600-\u06ff]/.test(sample)) return "ar-SA";
  if (/[\u0400-\u04ff]/.test(sample)) return "ru-RU";
  if (/[\u0900-\u097f]/.test(sample)) return "hi-IN";
  return "en-US";
}

/** Expand cloze `{{c1::answer}}` / `{{c1::answer::hint}}` for review display. */
export function renderClozePrompt(clozeText: string): {
  front: string;
  back: string;
} {
  const answers: string[] = [];
  const front = clozeText.replace(
    /\{\{c\d+::([^}:]+)(?:::[^}]*)?\}\}/g,
    (_m, answer: string) => {
      answers.push(answer);
      return "[…]";
    },
  );
  return {
    front,
    back: answers.length ? answers.join(" · ") : clozeText,
  };
}
