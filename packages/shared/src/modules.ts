import { z } from "zod";

/** Always enabled — not user-toggleable. */
export const CORE_ALWAYS_ON_MODULES = [
  "tasks",
  "calendar",
  "planner",
  "sync",
] as const;

/** Toggleable product surfaces (default on). */
export const TOGGLEABLE_CORE_MODULES = ["projects", "notes", "learn"] as const;

/** Optional modules (default off; no UI load when disabled). */
export const OPTIONAL_MODULES = [
  "kanban",
  "gantt",
  "time",
  "goals",
  "areas",
  "multipleTaskReminders",
  "reminders",
  "analytics",
  "collaboration",
  "aiScheduling",
  "knowledgeGraph",
  "flashcards",
  "aac",
] as const;

export const ModuleIdSchema = z.enum([
  ...CORE_ALWAYS_ON_MODULES,
  ...TOGGLEABLE_CORE_MODULES,
  ...OPTIONAL_MODULES,
]);
export type ModuleId = z.infer<typeof ModuleIdSchema>;

export const ToggleableModuleIdSchema = z.enum([
  ...TOGGLEABLE_CORE_MODULES,
  ...OPTIONAL_MODULES,
]);
export type ToggleableModuleId = z.infer<typeof ToggleableModuleIdSchema>;

export type EnabledModules = Record<ToggleableModuleId, boolean>;

export const DEFAULT_ENABLED_MODULES: EnabledModules = {
  projects: true,
  notes: true,
  learn: true,
  kanban: false,
  gantt: false,
  time: false,
  goals: false,
  areas: false,
  multipleTaskReminders: false,
  reminders: false,
  analytics: false,
  collaboration: false,
  aiScheduling: false,
  knowledgeGraph: false,
  flashcards: false,
  aac: false,
};

export function parseEnabledModules(raw: string | null | undefined): EnabledModules {
  const base = { ...DEFAULT_ENABLED_MODULES };
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<EnabledModules>;
    for (const key of Object.keys(base) as ToggleableModuleId[]) {
      if (typeof parsed[key] === "boolean") base[key] = parsed[key]!;
    }
  } catch {
    /* ignore */
  }
  return base;
}

export function isModuleEnabled(
  modules: EnabledModules,
  id: ModuleId,
): boolean {
  if ((CORE_ALWAYS_ON_MODULES as readonly string[]).includes(id)) return true;
  return modules[id as ToggleableModuleId] ?? false;
}

export const MODULE_META: Record<
  ToggleableModuleId,
  { label: string; description: string; optional: boolean }
> = {
  projects: {
    label: "Projects",
    description: "Organize work into goals with tasks and notes",
    optional: false,
  },
  notes: {
    label: "Notes",
    description:
      "OneNote-style notebooks with Markdown pages and Excalidraw boards",
    optional: false,
  },
  learn: {
    label: "Learn",
    description:
      "Work through textbook problems: PDF beside a canvas, organized Topic → Book → Part → Chapter → Problem → Sub problem",
    optional: false,
  },
  kanban: {
    label: "Kanban",
    description: "Board view of tasks",
    optional: true,
  },
  gantt: {
    label: "Gantt / Timeline",
    description: "Long-range project schedules",
    optional: true,
  },
  time: {
    label: "Time Tracking",
    description:
      "Per-task start/stop timers and estimate vs actual minutes. Work Mode (timesheets) is always on.",
    optional: true,
  },
  goals: {
    label: "Goals",
    description: "Goals above projects",
    optional: true,
  },
  areas: {
    label: "Life areas",
    description: "Filter projects and tasks by Personal, Franklin, or job areas",
    optional: true,
  },
  multipleTaskReminders: {
    label: "Multiple task reminders",
    description: "Add and manage more than one reminder before a task due date",
    optional: true,
  },
  reminders: {
    label: "Reminders",
    description:
      "Standalone alerts at a specific time — not tied to completing a task",
    optional: true,
  },
  analytics: {
    label: "Analytics",
    description: "Completion and planning metrics",
    optional: true,
  },
  collaboration: {
    label: "Collaboration",
    description: "Shared projects and assignees",
    optional: true,
  },
  aiScheduling: {
    label: "AI Scheduling",
    description: "Automatic scheduling suggestions",
    optional: true,
  },
  knowledgeGraph: {
    label: "Knowledge Graph",
    description:
      "Define terms with /define, link ideas, and browse a friendly concept map",
    optional: true,
  },
  flashcards: {
    label: "Flashcards",
    description:
      "Spaced-repetition cards from notes, with review and pronunciation",
    optional: true,
  },
  aac: {
    label: "Words / AAC",
    description:
      "Build sentences by tapping or typing with next-word suggestions — language practice and AAC",
    optional: true,
  },
};
