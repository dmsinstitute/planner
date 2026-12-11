import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, "../../data");
mkdirSync(dataDir, { recursive: true });

export const dbPath = process.env.DMS_DB_PATH ?? join(dataDir, "planner.db");

const sqlite = new Database(dbPath);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

export const db = drizzle(sqlite, { schema });

function tableCols(table: string): Set<string> {
  const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
    name: string;
  }[];
  return new Set(rows.map((r) => r.name));
}

function addColumn(table: string, col: string, ddl: string) {
  const cols = tableCols(table);
  if (!cols.has(col)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

export function migrate() {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      max_folder_depth INTEGER NOT NULL DEFAULT 7,
      enabled_modules TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS external_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      external_user_id TEXT,
      email TEXT,
      access_token TEXT,
      refresh_token TEXT,
      token_expires_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      parent_id TEXT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'task',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_inbox INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contexts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'custom',
      color TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS goals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      context_id TEXT,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      target_date TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      folder_id TEXT,
      goal_id TEXT,
      context_id TEXT,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      priority INTEGER NOT NULL DEFAULT 4,
      start_date TEXT,
      target_date TEXT,
      share_token TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT,
      folder_id TEXT,
      parent_task_id TEXT,
      title TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'todo',
      priority INTEGER NOT NULL DEFAULT 4,
      estimated_minutes INTEGER,
      actual_minutes INTEGER NOT NULL DEFAULT 0,
      timer_started_at TEXT,
      assignee_user_id TEXT,
      due_at TEXT,
      earliest_start TEXT,
      reminder_minutes_before INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      archived_at TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS time_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      minutes INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_dependencies (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      predecessor_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      successor_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_members (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notebooks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#2F6F5E',
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS note_sections (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT,
      folder_id TEXT,
      notebook_id TEXT,
      section_id TEXT,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      content_format TEXT NOT NULL DEFAULT 'markdown',
      color TEXT,
      pinned INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS note_links (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      target_note_id TEXT,
      target_title TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS note_tags (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS note_tag_links (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      tag_id TEXT NOT NULL REFERENCES note_tags(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_note_links (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendars (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      external_account_id TEXT,
      provider TEXT NOT NULL DEFAULT 'local',
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#2F6F5E',
      external_calendar_id TEXT,
      is_primary INTEGER NOT NULL DEFAULT 0,
      is_planning INTEGER NOT NULL DEFAULT 0,
      is_visible INTEGER NOT NULL DEFAULT 1,
      human_permission TEXT NOT NULL DEFAULT 'write',
      agent_permission TEXT NOT NULL DEFAULT 'none',
      sync_token TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      calendar_id TEXT NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT,
      location TEXT,
      meeting_url TEXT,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      timezone TEXT,
      all_day INTEGER NOT NULL DEFAULT 0,
      recurrence_rule TEXT,
      recurrence_parent_id TEXT,
      status TEXT,
      external_event_id TEXT,
      external_updated_at TEXT,
      sync_hash TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS planning_blocks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      calendar_id TEXT NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      external_event_id TEXT,
      status TEXT NOT NULL DEFAULT 'scheduled',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      object_type TEXT NOT NULL DEFAULT 'task',
      object_id TEXT NOT NULL DEFAULT '',
      task_id TEXT,
      planning_block_id TEXT,
      trigger_type TEXT NOT NULL DEFAULT 'exact',
      fire_at TEXT NOT NULL,
      minutes_before INTEGER NOT NULL DEFAULT 15,
      snoozed_until TEXT,
      delivered_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      push_token TEXT,
      name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reminder_id TEXT,
      title TEXT NOT NULL,
      body TEXT,
      href TEXT,
      delivered_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS flashcard_decks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en-US',
      note_id TEXT,
      folder_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS flashcards (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      deck_id TEXT NOT NULL REFERENCES flashcard_decks(id) ON DELETE CASCADE,
      note_id TEXT,
      card_type TEXT NOT NULL DEFAULT 'basic',
      front TEXT NOT NULL,
      back TEXT NOT NULL DEFAULT '',
      cloze_text TEXT,
      language TEXT,
      ease_factor INTEGER NOT NULL DEFAULT 2500,
      interval_days INTEGER NOT NULL DEFAULT 0,
      repetitions INTEGER NOT NULL DEFAULT 0,
      due_at TEXT NOT NULL,
      last_reviewed_at TEXT,
      suspended INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_folders_user ON folders(user_id);
    CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
    CREATE INDEX IF NOT EXISTS idx_goals_user ON goals(user_id);
    CREATE INDEX IF NOT EXISTS idx_contexts_user ON contexts(user_id);
    CREATE INDEX IF NOT EXISTS idx_time_entries_user ON time_entries(user_id);
    CREATE INDEX IF NOT EXISTS idx_time_entries_task ON time_entries(task_id);
    CREATE INDEX IF NOT EXISTS idx_task_deps_user ON task_dependencies(user_id);
    CREATE INDEX IF NOT EXISTS idx_task_deps_pred ON task_dependencies(predecessor_id);
    CREATE INDEX IF NOT EXISTS idx_task_deps_succ ON task_dependencies(successor_id);
    CREATE INDEX IF NOT EXISTS idx_project_members_project ON project_members(project_id);
    CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_note_tags_user ON note_tags(user_id);
    CREATE INDEX IF NOT EXISTS idx_note_tag_links_note ON note_tag_links(note_id);
    CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id);
    CREATE INDEX IF NOT EXISTS idx_notebooks_user ON notebooks(user_id);
    CREATE INDEX IF NOT EXISTS idx_note_sections_notebook ON note_sections(notebook_id);
    CREATE INDEX IF NOT EXISTS idx_planning_blocks_user ON planning_blocks(user_id);
    CREATE INDEX IF NOT EXISTS idx_events_calendar ON calendar_events(calendar_id);
    CREATE INDEX IF NOT EXISTS idx_reminders_fire ON reminders(fire_at);
    CREATE INDEX IF NOT EXISTS idx_flashcards_user_due ON flashcards(user_id, due_at);
    CREATE INDEX IF NOT EXISTS idx_flashcards_deck ON flashcards(deck_id);
    CREATE INDEX IF NOT EXISTS idx_flashcard_decks_user ON flashcard_decks(user_id);

    CREATE TABLE IF NOT EXISTS work_goals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      daily_minutes INTEGER NOT NULL DEFAULT 240,
      weekly_minutes INTEGER NOT NULL DEFAULT 1200,
      pay_period_days INTEGER NOT NULL DEFAULT 14,
      pay_period_anchor TEXT NOT NULL,
      calendar_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      task_id TEXT,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      started_at TEXT NOT NULL,
      ended_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_intervals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      work_session_id TEXT NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
      start_time TEXT NOT NULL,
      end_time TEXT,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      calendar_event_id TEXT,
      manually_edited INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_interval_edits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      interval_id TEXT NOT NULL REFERENCES work_intervals(id) ON DELETE CASCADE,
      field TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_work_goals_user ON work_goals(user_id);
    CREATE INDEX IF NOT EXISTS idx_work_sessions_user_date ON work_sessions(user_id, date);
    CREATE INDEX IF NOT EXISTS idx_work_intervals_session ON work_intervals(work_session_id);
    CREATE INDEX IF NOT EXISTS idx_work_intervals_user_start ON work_intervals(user_id, start_time);
    CREATE INDEX IF NOT EXISTS idx_work_intervals_event ON work_intervals(calendar_event_id);
  `);

  // Additive migrations for existing DBs
  addColumn("users", "max_folder_depth", "max_folder_depth INTEGER NOT NULL DEFAULT 7");
  addColumn(
    "users",
    "default_estimated_minutes",
    "default_estimated_minutes INTEGER NOT NULL DEFAULT 60",
  );
  addColumn("users", "task_estimate_presets", "task_estimate_presets TEXT");
  addColumn("users", "enabled_modules", "enabled_modules TEXT");
  addColumn("users", "kanban_prefs", "kanban_prefs TEXT");
  addColumn("users", "scheduling_prefs", "scheduling_prefs TEXT");
  addColumn("users", "color_palette", "color_palette TEXT");
  addColumn("users", "ui_prefs", "ui_prefs TEXT");
  addColumn("users", "password_hash", "password_hash TEXT");

  addColumn("tasks", "project_id", "project_id TEXT");
  addColumn("tasks", "description", "description TEXT");
  addColumn("tasks", "earliest_start", "earliest_start TEXT");
  addColumn("tasks", "archived", "archived INTEGER NOT NULL DEFAULT 0");
  addColumn("tasks", "actual_minutes", "actual_minutes INTEGER NOT NULL DEFAULT 0");
  addColumn("tasks", "timer_started_at", "timer_started_at TEXT");
  addColumn("tasks", "assignee_user_id", "assignee_user_id TEXT");
  addColumn("tasks", "deleted_at", "deleted_at TEXT");

  addColumn("projects", "goal_id", "goal_id TEXT");
  addColumn("projects", "share_token", "share_token TEXT");
  addColumn("projects", "context_id", "context_id TEXT");
  addColumn("projects", "franklin_design_id", "franklin_design_id TEXT");
  addColumn("projects", "franklin_endpoint", "franklin_endpoint TEXT");
  addColumn("projects", "franklin_last_sync_at", "franklin_last_sync_at TEXT");
  addColumn("projects", "franklin_last_digest", "franklin_last_digest TEXT");
  addColumn("projects", "franklin_fab_ready", "franklin_fab_ready INTEGER");
  addColumn("projects", "franklin_acceptance", "franklin_acceptance TEXT");
  addColumn("goals", "context_id", "context_id TEXT");

  addColumn("tasks", "source", "source TEXT NOT NULL DEFAULT 'manual'");
  addColumn("tasks", "gate_id", "gate_id TEXT");
  addColumn("tasks", "blocker", "blocker TEXT");
  addColumn("tasks", "next_action", "next_action TEXT");
  addColumn("tasks", "acceptance", "acceptance TEXT");
  addColumn("tasks", "evidence", "evidence TEXT");
  addColumn("tasks", "closed_by", "closed_by TEXT");
  addColumn(
    "tasks",
    "manual_override",
    "manual_override INTEGER NOT NULL DEFAULT 0",
  );
  addColumn("tasks", "manual_override_reason", "manual_override_reason TEXT");
  addColumn("tasks", "franklin_state", "franklin_state TEXT");
  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS idx_tasks_project_gate ON tasks(project_id, gate_id);
  `);

  // Life areas table for DBs created before contexts existed
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS contexts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'custom',
      color TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_contexts_user ON contexts(user_id);
    CREATE INDEX IF NOT EXISTS idx_projects_context ON projects(context_id);
    CREATE INDEX IF NOT EXISTS idx_goals_context ON goals(context_id);
  `);

  addColumn("calendars", "sync_token", "sync_token TEXT");

  addColumn("external_accounts", "scopes", "scopes TEXT");
  addColumn("external_accounts", "auth_error", "auth_error TEXT");

  addColumn("calendar_events", "meeting_url", "meeting_url TEXT");
  addColumn("calendar_events", "timezone", "timezone TEXT");
  addColumn("calendar_events", "recurrence_rule", "recurrence_rule TEXT");
  addColumn("calendar_events", "recurrence_parent_id", "recurrence_parent_id TEXT");
  addColumn("calendar_events", "status", "status TEXT");
  addColumn("calendar_events", "external_updated_at", "external_updated_at TEXT");
  addColumn("calendar_events", "sync_hash", "sync_hash TEXT");
  addColumn("calendar_events", "deleted_at", "deleted_at TEXT");

  addColumn("planning_blocks", "status", "status TEXT NOT NULL DEFAULT 'scheduled'");

  addColumn("notes", "notebook_id", "notebook_id TEXT");
  addColumn("notes", "section_id", "section_id TEXT");
  addColumn("notes", "color", "color TEXT");
  addColumn("notes", "pinned", "pinned INTEGER NOT NULL DEFAULT 0");
  addColumn("notes", "sort_order", "sort_order INTEGER NOT NULL DEFAULT 0");
  addColumn("notes", "page_level", "page_level INTEGER NOT NULL DEFAULT 0");
  addColumn("folders", "meta", "meta TEXT");
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      name TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT NOT NULL,
      expires_at TEXT
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  addColumn("folders", "kind", "kind TEXT NOT NULL DEFAULT 'task'");

  addColumn("reminders", "object_type", "object_type TEXT NOT NULL DEFAULT 'task'");
  addColumn("reminders", "object_id", "object_id TEXT NOT NULL DEFAULT ''");
  addColumn("reminders", "trigger_type", "trigger_type TEXT NOT NULL DEFAULT 'exact'");
  addColumn("reminders", "snoozed_until", "snoozed_until TEXT");
  addColumn("reminders", "title", "title TEXT");
  addColumn("reminders", "folder_id", "folder_id TEXT");
  addColumn("calendars", "last_full_sync_at", "last_full_sync_at TEXT");
  addColumn("calendars", "google_channel_id", "google_channel_id TEXT");
  addColumn("calendars", "google_resource_id", "google_resource_id TEXT");
  addColumn("calendars", "google_channel_token", "google_channel_token TEXT");
  addColumn(
    "calendars",
    "google_channel_expiration",
    "google_channel_expiration TEXT",
  );

  // Indexes that depend on additive columns (safe after ALTER)
  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_notes_notebook ON notes(notebook_id);
    CREATE INDEX IF NOT EXISTS idx_notes_section ON notes(section_id);
    CREATE INDEX IF NOT EXISTS idx_planning_blocks_range ON planning_blocks(start_time, end_time);
    CREATE INDEX IF NOT EXISTS idx_events_range ON calendar_events(start_time, end_time);
  `);

  // Migrate legacy task columns / statuses
  const taskCols = tableCols("tasks");
  if (taskCols.has("notes") && taskCols.has("description")) {
    sqlite.exec(`
      UPDATE tasks SET description = notes
      WHERE (description IS NULL OR description = '') AND notes IS NOT NULL
    `);
  }

  sqlite.exec(`UPDATE tasks SET status = 'todo' WHERE status = 'active'`);
  sqlite.exec(`
    UPDATE tasks SET archived = 1, archived_at = COALESCE(archived_at, updated_at)
    WHERE status = 'archived'
  `);
  sqlite.exec(`
    UPDATE tasks SET status = 'completed'
    WHERE status = 'archived' AND completed_at IS NOT NULL
  `);
  sqlite.exec(`
    UPDATE tasks SET status = 'cancelled'
    WHERE status = 'archived' AND completed_at IS NULL
  `);

  // Backfill reminder object fields
  sqlite.exec(`
    UPDATE reminders SET object_type = 'task', object_id = task_id
    WHERE (object_id IS NULL OR object_id = '') AND task_id IS NOT NULL
  `);
  sqlite.exec(`
    UPDATE reminders SET object_type = 'planning_block', object_id = planning_block_id
    WHERE (object_id IS NULL OR object_id = '') AND planning_block_id IS NOT NULL
  `);

  // Agent write default on Planning calendars
  sqlite.exec(`
    UPDATE calendars SET agent_permission = 'write'
    WHERE is_planning = 1 AND (agent_permission IS NULL OR agent_permission = 'none' OR agent_permission = 'read')
  `);
}
