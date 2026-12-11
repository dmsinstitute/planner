import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  avatarUrl: text("avatar_url"),
  /** scrypt hash for email/password accounts; null for Google-only users. */
  passwordHash: text("password_hash"),
  maxFolderDepth: integer("max_folder_depth").notNull().default(7),
  defaultEstimatedMinutes: integer("default_estimated_minutes")
    .notNull()
    .default(60),
  taskEstimatePresets: text("task_estimate_presets"),
  enabledModules: text("enabled_modules"),
  /** JSON: kanban column labels/order/WIP limits */
  kanbanPrefs: text("kanban_prefs"),
  /** JSON: work hours + AI scheduling preferences */
  schedulingPrefs: text("scheduling_prefs"),
  /** JSON: one custom RGB color palette preset */
  colorPalette: text("color_palette"),
  /** JSON: cross-device UI prefs (theme, calendar, nav, etc.) */
  uiPrefs: text("ui_prefs"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const externalAccounts = sqliteTable("external_accounts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  externalUserId: text("external_user_id"),
  email: text("email"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  tokenExpiresAt: text("token_expires_at"),
  /** Space-separated OAuth scopes last granted (detect Calendar connect). */
  scopes: text("scopes"),
  /** Set when Google refresh fails (e.g. invalid_grant); clear on reconnect. */
  authError: text("auth_error"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const folders = sqliteTable("folders", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  parentId: text("parent_id"),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("task"),
  sortOrder: integer("sort_order").notNull().default(0),
  isInbox: integer("is_inbox", { mode: "boolean" }).notNull().default(false),
  meta: text("meta"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/**
 * Login sessions (kind "web", cookie) and API tokens (kind "api", Bearer).
 * id = SHA-256 of the raw token; the raw token is never stored.
 */
export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  name: text("name"),
  userAgent: text("user_agent"),
  createdAt: text("created_at").notNull(),
  lastUsedAt: text("last_used_at").notNull(),
  expiresAt: text("expires_at"),
});

/** Uploaded files (Learn PDFs). Bytes live on disk next to the DB, not in SQLite. */
export const files = sqliteTable("files", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  createdAt: text("created_at").notNull(),
});

/** Life areas (UI label “Areas”): Personal, Jobs, or custom — orthogonal to Goals. */
export const contexts = sqliteTable("contexts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("custom"),
  color: text("color"),
  sortOrder: integer("sort_order").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const goals = sqliteTable("goals", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  contextId: text("context_id"),
  name: text("name").notNull(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  targetDate: text("target_date"),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  completedAt: text("completed_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  folderId: text("folder_id"),
  goalId: text("goal_id"),
  contextId: text("context_id"),
  name: text("name").notNull(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  priority: integer("priority").notNull().default(4),
  startDate: text("start_date"),
  targetDate: text("target_date"),
  shareToken: text("share_token"),
  franklinDesignId: text("franklin_design_id"),
  franklinEndpoint: text("franklin_endpoint"),
  franklinLastSyncAt: text("franklin_last_sync_at"),
  franklinLastDigest: text("franklin_last_digest"),
  franklinFabReady: integer("franklin_fab_ready", { mode: "boolean" }),
  franklinAcceptance: text("franklin_acceptance"),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  completedAt: text("completed_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const tasks = sqliteTable("tasks", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  projectId: text("project_id"),
  folderId: text("folder_id"),
  parentTaskId: text("parent_task_id"),
  title: text("title").notNull(),
  description: text("description"),
  status: text("status").notNull().default("todo"),
  priority: integer("priority").notNull().default(4),
  estimatedMinutes: integer("estimated_minutes"),
  actualMinutes: integer("actual_minutes").notNull().default(0),
  timerStartedAt: text("timer_started_at"),
  assigneeUserId: text("assignee_user_id"),
  dueAt: text("due_at"),
  earliestStart: text("earliest_start"),
  reminderMinutesBefore: integer("reminder_minutes_before"),
  sortOrder: integer("sort_order").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  completedAt: text("completed_at"),
  archivedAt: text("archived_at"),
  deletedAt: text("deleted_at"),
  source: text("source").notNull().default("manual"),
  gateId: text("gate_id"),
  blocker: text("blocker"),
  nextAction: text("next_action"),
  acceptance: text("acceptance"),
  evidence: text("evidence"),
  closedBy: text("closed_by"),
  manualOverride: integer("manual_override", { mode: "boolean" })
    .notNull()
    .default(false),
  manualOverrideReason: text("manual_override_reason"),
  franklinState: text("franklin_state"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const timeEntries = sqliteTable("time_entries", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  taskId: text("task_id")
    .notNull()
    .references(() => tasks.id, { onDelete: "cascade" }),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
  minutes: integer("minutes").notNull().default(0),
  note: text("note"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Task dependency edges for Gantt (predecessor must finish before successor). */
export const taskDependencies = sqliteTable("task_dependencies", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  predecessorId: text("predecessor_id")
    .notNull()
    .references(() => tasks.id, { onDelete: "cascade" }),
  successorId: text("successor_id")
    .notNull()
    .references(() => tasks.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
});

export const projectMembers = sqliteTable("project_members", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("member"),
  createdAt: text("created_at").notNull(),
});

/** OneNote-style notebook (top-level container for notes). */
export const notebooks = sqliteTable("notebooks", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color").notNull().default("#2F6F5E"),
  sortOrder: integer("sort_order").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Section within a notebook (OneNote section tabs). */
export const noteSections = sqliteTable("note_sections", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  notebookId: text("notebook_id")
    .notNull()
    .references(() => notebooks.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const notes = sqliteTable("notes", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  projectId: text("project_id"),
  folderId: text("folder_id"),
  notebookId: text("notebook_id"),
  sectionId: text("section_id"),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  contentFormat: text("content_format").notNull().default("markdown"),
  color: text("color"),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  pageLevel: integer("page_level").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const noteLinks = sqliteTable("note_links", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  sourceNoteId: text("source_note_id")
    .notNull()
    .references(() => notes.id, { onDelete: "cascade" }),
  targetNoteId: text("target_note_id"),
  targetTitle: text("target_title").notNull(),
  createdAt: text("created_at").notNull(),
});

export const noteTags = sqliteTable("note_tags", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color"),
  createdAt: text("created_at").notNull(),
});

export const noteTagLinks = sqliteTable("note_tag_links", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  noteId: text("note_id")
    .notNull()
    .references(() => notes.id, { onDelete: "cascade" }),
  tagId: text("tag_id")
    .notNull()
    .references(() => noteTags.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
});

export const taskNoteLinks = sqliteTable("task_note_links", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  taskId: text("task_id")
    .notNull()
    .references(() => tasks.id, { onDelete: "cascade" }),
  noteId: text("note_id")
    .notNull()
    .references(() => notes.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
});

export const calendars = sqliteTable("calendars", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  externalAccountId: text("external_account_id"),
  provider: text("provider").notNull().default("local"),
  name: text("name").notNull(),
  color: text("color").notNull().default("#2F6F5E"),
  externalCalendarId: text("external_calendar_id"),
  isPrimary: integer("is_primary", { mode: "boolean" }).notNull().default(false),
  isPlanning: integer("is_planning", { mode: "boolean" }).notNull().default(false),
  isVisible: integer("is_visible", { mode: "boolean" }).notNull().default(true),
  humanPermission: text("human_permission").notNull().default("write"),
  agentPermission: text("agent_permission").notNull().default("none"),
  syncToken: text("sync_token"),
  lastFullSyncAt: text("last_full_sync_at"),
  googleChannelId: text("google_channel_id"),
  googleResourceId: text("google_resource_id"),
  googleChannelToken: text("google_channel_token"),
  googleChannelExpiration: text("google_channel_expiration"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const calendarEvents = sqliteTable("calendar_events", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  calendarId: text("calendar_id")
    .notNull()
    .references(() => calendars.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  location: text("location"),
  meetingUrl: text("meeting_url"),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  timezone: text("timezone"),
  allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
  recurrenceRule: text("recurrence_rule"),
  recurrenceParentId: text("recurrence_parent_id"),
  status: text("status"),
  externalEventId: text("external_event_id"),
  externalUpdatedAt: text("external_updated_at"),
  syncHash: text("sync_hash"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const planningBlocks = sqliteTable("planning_blocks", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  taskId: text("task_id")
    .notNull()
    .references(() => tasks.id, { onDelete: "cascade" }),
  calendarId: text("calendar_id")
    .notNull()
    .references(() => calendars.id, { onDelete: "cascade" }),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  externalEventId: text("external_event_id"),
  status: text("status").notNull().default("scheduled"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const reminders = sqliteTable("reminders", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  objectType: text("object_type").notNull().default("task"),
  objectId: text("object_id").notNull().default(""),
  title: text("title"),
  taskId: text("task_id"),
  planningBlockId: text("planning_block_id"),
  triggerType: text("trigger_type").notNull().default("exact"),
  fireAt: text("fire_at").notNull(),
  minutesBefore: integer("minutes_before").notNull().default(15),
  snoozedUntil: text("snoozed_until"),
  deliveredAt: text("delivered_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  folderId: text("folder_id"),
});

export const devices = sqliteTable("devices", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(),
  pushToken: text("push_token"),
  name: text("name"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const pendingNotifications = sqliteTable("pending_notifications", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  reminderId: text("reminder_id"),
  title: text("title").notNull(),
  body: text("body"),
  href: text("href"),
  deliveredAt: text("delivered_at"),
  createdAt: text("created_at").notNull(),
});

export const flashcardDecks = sqliteTable("flashcard_decks", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  language: text("language").notNull().default("en-US"),
  noteId: text("note_id"),
  folderId: text("folder_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Per-user work targets (hours are stored as minutes). */
export const workGoals = sqliteTable("work_goals", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  dailyMinutes: integer("daily_minutes").notNull().default(240),
  weeklyMinutes: integer("weekly_minutes").notNull().default(1200),
  payPeriodDays: integer("pay_period_days").notNull().default(14),
  payPeriodAnchor: text("pay_period_anchor").notNull(),
  calendarId: text("calendar_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const workSessions = sqliteTable("work_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  taskId: text("task_id"),
  note: text("note"),
  status: text("status").notNull().default("active"),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const workIntervals = sqliteTable("work_intervals", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  workSessionId: text("work_session_id")
    .notNull()
    .references(() => workSessions.id, { onDelete: "cascade" }),
  startTime: text("start_time").notNull(),
  endTime: text("end_time"),
  durationSeconds: integer("duration_seconds").notNull().default(0),
  calendarEventId: text("calendar_event_id"),
  manuallyEdited: integer("manually_edited", { mode: "boolean" })
    .notNull()
    .default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const workIntervalEdits = sqliteTable("work_interval_edits", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  intervalId: text("interval_id")
    .notNull()
    .references(() => workIntervals.id, { onDelete: "cascade" }),
  field: text("field").notNull(),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  createdAt: text("created_at").notNull(),
});

export const flashcards = sqliteTable("flashcards", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  deckId: text("deck_id")
    .notNull()
    .references(() => flashcardDecks.id, { onDelete: "cascade" }),
  noteId: text("note_id"),
  cardType: text("card_type").notNull().default("basic"),
  front: text("front").notNull(),
  back: text("back").notNull().default(""),
  clozeText: text("cloze_text"),
  language: text("language"),
  easeFactor: integer("ease_factor").notNull().default(2500),
  intervalDays: integer("interval_days").notNull().default(0),
  repetitions: integer("repetitions").notNull().default(0),
  dueAt: text("due_at").notNull(),
  lastReviewedAt: text("last_reviewed_at"),
  suspended: integer("suspended", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
