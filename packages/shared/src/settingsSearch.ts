import { MODULE_META, OPTIONAL_MODULES, TOGGLEABLE_CORE_MODULES } from "./modules";
import type { SearchResult } from "./models";

export type SettingsSearchEntry = {
  id: string;
  sectionId: string;
  title: string;
  subtitle: string;
  keywords: string;
};

function entry(
  id: string,
  sectionId: string,
  title: string,
  subtitle: string,
  keywords = "",
): SettingsSearchEntry {
  return { id, sectionId, title, subtitle, keywords };
}

const STATIC_SETTINGS: SettingsSearchEntry[] = [
  entry(
    "account",
    "account",
    "Account",
    "Settings",
    "sign in local this device guest cloud sync backup",
  ),
  entry("open", "open", "Open extra surfaces", "Settings", "apps links modules pages"),
  entry("theme", "theme", "Theme", "Settings", "appearance dark light system look"),
  entry(
    "time-format",
    "theme",
    "Time format",
    "Settings · Theme",
    "12-hour 24-hour clock am pm calendar planner",
  ),
  entry(
    "color-palette",
    "theme",
    "Custom color palette",
    "Settings · Theme",
    "rgb accent background colors personal preset",
  ),
  entry(
    "notes-fullscreen",
    "notes-fullscreen",
    "Exit fullscreen position",
    "Settings · Notes",
    "excalidraw chip notes board",
  ),
  entry(
    "navigation",
    "navigation",
    "Navigation reorder",
    "Settings",
    "sidebar menu drag order nav",
  ),
  entry("modules", "modules", "Modules", "Settings", "enable disable optional features"),
  entry(
    "work-mode",
    "work-mode",
    "Work Mode",
    "Settings",
    "timer timesheet payroll hours daily weekly goal start pause stop csv",
  ),
  entry(
    "flashcards",
    "flashcards",
    "Flashcard due-count badge",
    "Settings · Flashcards",
    "review spaced repetition nav",
  ),
  entry(
    "platforms",
    "platforms",
    "Platforms",
    "Settings",
    "ipad pwa android ubuntu tauri install home screen",
  ),
  entry(
    "notifications",
    "notifications",
    "Notifications",
    "Settings",
    "push reminder alert background enable",
  ),
  entry(
    "calendar-planner",
    "calendar-planner",
    "Calendar & Planner",
    "Settings",
    "timeline hour grid",
  ),
  entry(
    "timeline-scroll",
    "calendar-planner",
    "Timeline starts at",
    "Settings · Calendar",
    "scroll hour calendar planner morning",
  ),
  entry(
    "calendar-minor",
    "calendar-planner",
    "Minor hour lines",
    "Settings · Calendar",
    "grid interval quarter half",
  ),
  entry(
    "calendar-sources",
    "calendar-planner",
    "Show calendar sources",
    "Settings · Calendar",
    "toggles calendars visibility",
  ),
  entry(
    "block-time",
    "calendar-planner",
    "Show time on scheduled blocks",
    "Settings · Planner",
    "start end labels",
  ),
  entry("tasks", "tasks", "Tasks", "Settings", "todo estimate inbox"),
  entry(
    "quick-add",
    "tasks",
    "Show Quick Add",
    "Settings · Tasks",
    "fab plus shortcut n r floating reminder drag task",
  ),
  entry(
    "default-estimate",
    "tasks",
    "Default estimate (minutes)",
    "Settings · Tasks",
    "duration time budget remaining",
  ),
  entry(
    "search-completed",
    "tasks",
    "Include completed tasks in search",
    "Settings · Search",
    "done finished search overlay slash",
  ),
  entry(
    "search-deleted",
    "tasks",
    "Include deleted tasks in search",
    "Settings · Search",
    "trash removed search overlay slash",
  ),
  entry("task-folders", "task-folders", "Task folders", "Settings", "nesting depth"),
  entry(
    "include-descendants",
    "task-folders",
    "Include tasks from subfolders",
    "Settings · Folders",
    "nested children folder view",
  ),
  entry(
    "location-path",
    "task-folders",
    "Show project / folder path on tasks",
    "Settings · Folders",
    "location breadcrumb",
  ),
  entry(
    "max-depth",
    "task-folders",
    "Maximum folder nesting depth",
    "Settings · Folders",
    "levels hierarchy",
  ),
  entry(
    "task-colors",
    "task-colors",
    "Task colors",
    "Settings",
    "folder project tint accent",
  ),
  entry(
    "life-areas",
    "life-areas",
    "Life areas",
    "Settings",
    "personal franklin jobs contexts",
  ),
  entry(
    "google-calendar",
    "google-calendar",
    "Google Calendar",
    "Settings",
    "sync connect reconnect meetings oauth",
  ),
  entry(
    "local-backup",
    "local-backup",
    "Local backup",
    "Settings",
    "zip markdown folder download snapshot",
  ),
  entry("trash", "trash", "Trash", "Settings", "restore deleted permanently"),
  entry("legal", "legal", "Legal", "Settings", "privacy terms policy"),
];

const MODULE_SETTINGS: SettingsSearchEntry[] = [
  ...TOGGLEABLE_CORE_MODULES,
  ...OPTIONAL_MODULES,
].map((id) => {
  const meta = MODULE_META[id];
  return entry(
    `module-${id}`,
    "modules",
    meta.label,
    "Settings · Modules",
    `${meta.description} ${id} ${meta.optional ? "optional" : "core"}`,
  );
});

export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
  ...STATIC_SETTINGS,
  ...MODULE_SETTINGS,
];

function haystack(entry: SettingsSearchEntry): string {
  return `${entry.title} ${entry.subtitle} ${entry.keywords} ${entry.id}`.toLowerCase();
}

/** Match Settings controls for the global search overlay. */
export function matchSettingsSearch(q: string): SearchResult[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const out: SearchResult[] = [];
  for (const item of SETTINGS_SEARCH_ENTRIES) {
    if (!textMatchesQuery(haystack(item), needle)) continue;
    out.push({
      type: "setting",
      id: item.id,
      title: item.title,
      subtitle: item.subtitle,
      href: `/settings#${item.id}`,
    });
  }
  return out;
}

function textMatchesQuery(hay: string, needle: string): boolean {
  if (hay.includes(needle)) return true;
  const words = needle.split(/\s+/).filter((w) => w.length > 0);
  return words.length > 0 && words.every((w) => hay.includes(w));
}

export function settingsSectionIdForHash(hash: string): string | null {
  const id = hash.replace(/^#/, "").trim();
  if (!id) return null;
  const item = SETTINGS_SEARCH_ENTRIES.find((e) => e.id === id);
  return item?.sectionId ?? (SETTINGS_SEARCH_ENTRIES.some((e) => e.sectionId === id) ? id : null);
}
