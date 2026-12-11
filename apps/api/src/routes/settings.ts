import { Hono } from "hono";
import { eq } from "drizzle-orm";
import {
  ColorPalettePresetSchema,
  DEFAULT_ENABLED_MODULES,
  DEFAULT_ESTIMATED_MINUTES,
  DEFAULT_MAX_FOLDER_DEPTH,
  DEFAULT_TASK_ESTIMATE_PRESETS,
  KanbanPrefsSchema,
  normalizeTaskEstimatePresets,
  parseEnabledModules,
  SchedulingPrefsSchema,
  UiPrefsSchema,
  UpdateUserSettingsInputSchema,
  type ColorPalettePreset,
  type EnabledModules,
  type KanbanPrefs,
  type SchedulingPrefs,
  type UiPrefs,
} from "@dms/shared";
import { db } from "../db/client.js";
import { users } from "../db/schema.js";
import { nowIso } from "../util.js";

export const settingsRoute = new Hono();

function parseJsonPrefs<T>(
  raw: string | null | undefined,
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
): T | null {
  if (!raw) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? (parsed.data as T) : null;
  } catch {
    return null;
  }
}

function settingsFor(row: {
  maxFolderDepth: number;
  defaultEstimatedMinutes?: number | null;
  taskEstimatePresets?: string | null;
  enabledModules: string | null;
  kanbanPrefs?: string | null;
  schedulingPrefs?: string | null;
  colorPalette?: string | null;
  uiPrefs?: string | null;
}) {
  let taskEstimatePresets: number[] = [...DEFAULT_TASK_ESTIMATE_PRESETS];
  if (row.taskEstimatePresets) {
    try {
      taskEstimatePresets = normalizeTaskEstimatePresets(
        JSON.parse(row.taskEstimatePresets),
      );
    } catch {
      // keep defaults
    }
  }
  return {
    maxFolderDepth: row.maxFolderDepth ?? DEFAULT_MAX_FOLDER_DEPTH,
    defaultEstimatedMinutes:
      row.defaultEstimatedMinutes ?? DEFAULT_ESTIMATED_MINUTES,
    taskEstimatePresets,
    enabledModules: parseEnabledModules(row.enabledModules),
    kanbanPrefs: parseJsonPrefs<KanbanPrefs>(row.kanbanPrefs, KanbanPrefsSchema),
    schedulingPrefs: parseJsonPrefs<SchedulingPrefs>(
      row.schedulingPrefs,
      SchedulingPrefsSchema,
    ),
    colorPalette: parseJsonPrefs<ColorPalettePreset>(
      row.colorPalette,
      ColorPalettePresetSchema,
    ),
    uiPrefs: parseJsonPrefs<UiPrefs>(row.uiPrefs, UiPrefsSchema),
  };
}

settingsRoute.get("/", (c) => {
  const user = c.get("user");
  const row = db.select().from(users).where(eq(users.id, user.id)).get();
  if (!row) {
    return c.json({
      maxFolderDepth: DEFAULT_MAX_FOLDER_DEPTH,
      defaultEstimatedMinutes: DEFAULT_ESTIMATED_MINUTES,
      taskEstimatePresets: [...DEFAULT_TASK_ESTIMATE_PRESETS],
      enabledModules: DEFAULT_ENABLED_MODULES,
      kanbanPrefs: null,
      schedulingPrefs: null,
      colorPalette: null,
      uiPrefs: null,
    });
  }
  return c.json(settingsFor(row));
});

settingsRoute.patch("/", async (c) => {
  const user = c.get("user");
  const body = UpdateUserSettingsInputSchema.parse(await c.req.json());
  const existing = db.select().from(users).where(eq(users.id, user.id)).get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const maxFolderDepth =
    body.maxFolderDepth ??
    existing.maxFolderDepth ??
    DEFAULT_MAX_FOLDER_DEPTH;

  const defaultEstimatedMinutes =
    body.defaultEstimatedMinutes ??
    existing.defaultEstimatedMinutes ??
    DEFAULT_ESTIMATED_MINUTES;

  const currentModules = parseEnabledModules(existing.enabledModules);
  let enabledModules: EnabledModules = currentModules;
  if (body.enabledModules) {
    enabledModules = { ...currentModules, ...body.enabledModules };
  }

  const currentKanban = parseJsonPrefs<KanbanPrefs>(
    existing.kanbanPrefs,
    KanbanPrefsSchema,
  );
  const kanbanPrefs: KanbanPrefs | null =
    body.kanbanPrefs !== undefined ? body.kanbanPrefs : currentKanban;

  const currentScheduling = parseJsonPrefs<SchedulingPrefs>(
    existing.schedulingPrefs,
    SchedulingPrefsSchema,
  );
  let schedulingPrefs: SchedulingPrefs | null = currentScheduling;
  if (body.schedulingPrefs !== undefined) {
    schedulingPrefs =
      body.schedulingPrefs === null
        ? null
        : { ...(currentScheduling ?? {}), ...body.schedulingPrefs };
  }

  const currentPalette = parseJsonPrefs<ColorPalettePreset>(
    existing.colorPalette,
    ColorPalettePresetSchema,
  );
  const colorPalette: ColorPalettePreset | null =
    body.colorPalette !== undefined ? body.colorPalette : currentPalette;

  const currentUi = parseJsonPrefs<UiPrefs>(existing.uiPrefs, UiPrefsSchema);
  let uiPrefs: UiPrefs | null = currentUi;
  if (body.uiPrefs !== undefined) {
    if (body.uiPrefs === null) {
      uiPrefs = null;
    } else {
      uiPrefs = {
        ...(currentUi ?? {}),
        ...body.uiPrefs,
        entityTaskColors:
          body.uiPrefs.entityTaskColors !== undefined
            ? body.uiPrefs.entityTaskColors
            : currentUi?.entityTaskColors,
      };
    }
  }

  let taskEstimatePresets: number[] | null = null;
  if (body.taskEstimatePresets !== undefined) {
    taskEstimatePresets = normalizeTaskEstimatePresets(body.taskEstimatePresets);
  } else if ((existing as unknown as { taskEstimatePresets?: string | null }).taskEstimatePresets) {
    try {
      taskEstimatePresets = normalizeTaskEstimatePresets(
        JSON.parse((existing as unknown as { taskEstimatePresets: string }).taskEstimatePresets),
      );
    } catch {
      taskEstimatePresets = [...DEFAULT_TASK_ESTIMATE_PRESETS];
    }
  } else {
    taskEstimatePresets = [...DEFAULT_TASK_ESTIMATE_PRESETS];
  }

  const patch: {
    maxFolderDepth: number;
    defaultEstimatedMinutes: number;
    enabledModules: string;
    updatedAt: string;
    taskEstimatePresets?: string | null;
    kanbanPrefs?: string | null;
    schedulingPrefs?: string | null;
    colorPalette?: string | null;
    uiPrefs?: string | null;
  } = {
    maxFolderDepth,
    defaultEstimatedMinutes,
    enabledModules: JSON.stringify(enabledModules),
    updatedAt: nowIso(),
  };

  if (body.taskEstimatePresets !== undefined) {
    patch.taskEstimatePresets = JSON.stringify(taskEstimatePresets);
  }
  if (body.kanbanPrefs !== undefined) {
    patch.kanbanPrefs =
      kanbanPrefs === null ? null : JSON.stringify(kanbanPrefs);
  }
  if (body.schedulingPrefs !== undefined) {
    patch.schedulingPrefs =
      schedulingPrefs === null ? null : JSON.stringify(schedulingPrefs);
  }
  if (body.colorPalette !== undefined) {
    patch.colorPalette =
      colorPalette === null ? null : JSON.stringify(colorPalette);
  }
  if (body.uiPrefs !== undefined) {
    patch.uiPrefs = uiPrefs === null ? null : JSON.stringify(uiPrefs);
  }

  db.update(users).set(patch).where(eq(users.id, user.id)).run();

  const updated = db.select().from(users).where(eq(users.id, user.id)).get()!;
  return c.json(settingsFor(updated));
});
