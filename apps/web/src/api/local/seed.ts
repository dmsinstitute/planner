import {
  DEFAULT_ENABLED_MODULES,
  DEFAULT_ESTIMATED_MINUTES,
  DEFAULT_MAX_FOLDER_DEPTH,
  DEFAULT_PAY_PERIOD_DAYS,
  DEFAULT_TASK_ESTIMATE_PRESETS,
  DEFAULT_WORK_DAILY_MINUTES,
  DEFAULT_WORK_WEEKLY_MINUTES,
  mondayAnchorFor,
  normalizeTaskEstimatePresets,
  WORK_CALENDAR_COLOR,
  WORK_CALENDAR_NAME,
  type UserSettings,
} from "@dms/shared";
import { LOCAL_USER_ID, localGuestUser } from "../session";
import { getAll, getMeta, putRow, setMeta } from "./idb";
import { newId, nowIso } from "./ids";

const CONTEXT_COLOR = "#2F6F5E";
const NOTEBOOK_COLOR = "#2F6F5E";

export async function defaultSettings(): Promise<UserSettings> {
  const stored = await getMeta<UserSettings>("settings");
  if (stored) {
    return {
      maxFolderDepth: stored.maxFolderDepth ?? DEFAULT_MAX_FOLDER_DEPTH,
      defaultEstimatedMinutes:
        stored.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES,
      taskEstimatePresets: stored.taskEstimatePresets
        ? normalizeTaskEstimatePresets(stored.taskEstimatePresets)
        : [...DEFAULT_TASK_ESTIMATE_PRESETS],
      enabledModules: stored.enabledModules ?? { ...DEFAULT_ENABLED_MODULES },
      kanbanPrefs: stored.kanbanPrefs ?? null,
      schedulingPrefs: stored.schedulingPrefs ?? null,
      colorPalette: stored.colorPalette ?? null,
      uiPrefs: stored.uiPrefs ?? null,
    };
  }
  return {
    maxFolderDepth: DEFAULT_MAX_FOLDER_DEPTH,
    defaultEstimatedMinutes: DEFAULT_ESTIMATED_MINUTES,
    taskEstimatePresets: [...DEFAULT_TASK_ESTIMATE_PRESETS],
    enabledModules: { ...DEFAULT_ENABLED_MODULES },
    kanbanPrefs: null,
    schedulingPrefs: null,
    colorPalette: null,
    uiPrefs: null,
  };
}

export async function saveSettings(settings: UserSettings): Promise<UserSettings> {
  await setMeta("settings", settings);
  return settings;
}

let prepared = false;
let seeding: Promise<void> | null = null;

export async function ensureLocalSeeded(): Promise<void> {
  if (prepared) return;
  if (!seeding) {
    seeding = prepareLocal()
      .then(() => {
        prepared = true;
      })
      .catch((err) => {
        seeding = null;
        throw err;
      });
  }
  await seeding;
}

async function prepareLocal(): Promise<void> {
  if (!(await getMeta<boolean>("seeded"))) {
    await seedLocalFirstRun();
  }
  await ensureNoteFolder();
}

async function seedLocalFirstRun(): Promise<void> {
  if (await getMeta<boolean>("seeded")) return;
  const ts = nowIso();
  const user = localGuestUser();
  user.createdAt = ts;
  user.updatedAt = ts;
  await setMeta("user", user);
  await saveSettings(await defaultSettings());

  await putRow("folders", {
    id: newId("folder"),
    userId: LOCAL_USER_ID,
    parentId: null,
    name: "Inbox",
    kind: "task",
    sortOrder: 0,
    isInbox: true,
    createdAt: ts,
    updatedAt: ts,
  });

  await putRow("folders", {
    id: newId("folder"),
    userId: LOCAL_USER_ID,
    parentId: null,
    name: "Personal",
    kind: "note",
    sortOrder: 0,
    isInbox: false,
    createdAt: ts,
    updatedAt: ts,
  });

  await putRow("contexts", {
    id: newId("ctx"),
    userId: LOCAL_USER_ID,
    name: "Personal",
    kind: "personal",
    color: CONTEXT_COLOR,
    sortOrder: 0,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  });

  await putRow("calendars", {
    id: newId("cal"),
    userId: LOCAL_USER_ID,
    externalAccountId: null,
    provider: "local",
    name: "Personal",
    color: "#2F6F5E",
    externalCalendarId: null,
    isPrimary: true,
    isPlanning: false,
    isVisible: true,
    humanPermission: "write",
    agentPermission: "none",
    createdAt: ts,
    updatedAt: ts,
  });

  await putRow("calendars", {
    id: newId("cal"),
    userId: LOCAL_USER_ID,
    externalAccountId: null,
    provider: "local",
    name: "Planning",
    color: "#C45C26",
    externalCalendarId: null,
    isPrimary: false,
    isPlanning: true,
    isVisible: true,
    humanPermission: "write",
    agentPermission: "write",
    createdAt: ts,
    updatedAt: ts,
  });

  const notebookId = newId("nbook");
  const sectionId = newId("nsec");
  await putRow("notebooks", {
    id: notebookId,
    userId: LOCAL_USER_ID,
    name: "Personal",
    color: NOTEBOOK_COLOR,
    sortOrder: 0,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  });
  await putRow("noteSections", {
    id: sectionId,
    userId: LOCAL_USER_ID,
    notebookId,
    name: "Quick Notes",
    color: null,
    sortOrder: 0,
    createdAt: ts,
    updatedAt: ts,
  });

  await setMeta("seeded", true);
}

export async function inboxFolder() {
  const folders = await getAll<Record<string, unknown> & { id: string }>(
    "folders",
  );
  return folders.find((f) => f.isInbox === true);
}

/** Notes sidebar is folder-kind=note (labeled Notebooks), not the notebooks table. */
export async function ensureNoteFolder() {
  const folders = await getAll<Record<string, unknown> & { id: string; kind?: string }>(
    "folders",
  );
  if (folders.some((f) => f.kind === "note")) return;
  const ts = nowIso();
  await putRow("folders", {
    id: newId("folder"),
    userId: LOCAL_USER_ID,
    parentId: null,
    name: "Personal",
    kind: "note",
    sortOrder: 0,
    isInbox: false,
    createdAt: ts,
    updatedAt: ts,
  });
}

export async function planningCalendar() {
  const cals = await getAll<Record<string, unknown> & { id: string }>(
    "calendars",
  );
  return cals.find((c) => c.isPlanning === true) ?? cals[0];
}

export async function ensureWorkCalendar(): Promise<string> {
  const cals = await getAll<Record<string, unknown> & { id: string }>(
    "calendars",
  );
  const named = cals.find(
    (c) => c.name === WORK_CALENDAR_NAME && c.isPlanning !== true,
  );
  if (named) return named.id;
  const ts = nowIso();
  const row = {
    id: newId("cal"),
    userId: LOCAL_USER_ID,
    externalAccountId: null,
    provider: "local",
    name: WORK_CALENDAR_NAME,
    color: WORK_CALENDAR_COLOR,
    externalCalendarId: null,
    isPrimary: false,
    isPlanning: false,
    isVisible: true,
    humanPermission: "write",
    agentPermission: "none",
    createdAt: ts,
    updatedAt: ts,
  };
  await putRow("calendars", row);
  return row.id;
}

export async function ensureWorkGoal() {
  const existing = (await getAll<Record<string, unknown> & { id: string }>(
    "workGoals",
  ))[0];
  const calendarId = await ensureWorkCalendar();
  const ts = nowIso();
  if (existing) {
    if (existing.calendarId !== calendarId) {
      const next = { ...existing, calendarId, updatedAt: ts };
      await putRow("workGoals", next);
      return next;
    }
    return existing;
  }
  const row = {
    id: newId("wgoal"),
    userId: LOCAL_USER_ID,
    dailyMinutes: DEFAULT_WORK_DAILY_MINUTES,
    weeklyMinutes: DEFAULT_WORK_WEEKLY_MINUTES,
    payPeriodDays: DEFAULT_PAY_PERIOD_DAYS,
    payPeriodAnchor: mondayAnchorFor(),
    calendarId,
    createdAt: ts,
    updatedAt: ts,
  };
  await putRow("workGoals", row);
  return row;
}
