import type {
  CalendarEvent,
  PlanningBlock,
  Project,
  Reminder,
  Task,
} from "@dms/shared";

export function reminderKindLabel(kind: string | undefined): string {
  switch (kind) {
    case "task":
    case "planning_block":
      return "Task";
    case "event":
    case "calendar_event":
      return "Event";
    case "project":
      return "Project";
    default:
      return "Reminder";
  }
}

export function reminderSubject(
  r: Reminder,
  ctx: {
    taskMap: Record<string, Task>;
    blocks: PlanningBlock[];
    events: CalendarEvent[];
    projects: Project[];
  },
): { title: string; kindLabel: string } {
  if (r.targetTitle?.trim()) {
    return {
      title: r.targetTitle.trim(),
      kindLabel: reminderKindLabel(r.targetKind ?? r.objectType),
    };
  }

  if (r.objectType === "calendar_event") {
    const ev = ctx.events.find((e) => e.id === r.objectId);
    return {
      title: ev?.title || r.title?.trim() || "Event",
      kindLabel: "Event",
    };
  }
  if (r.objectType === "project") {
    const project = ctx.projects.find((p) => p.id === r.objectId);
    return {
      title: project?.name || r.title?.trim() || "Project",
      kindLabel: "Project",
    };
  }

  const taskId = r.taskId || (r.objectType === "task" ? r.objectId : null);
  const blockId =
    r.planningBlockId ||
    (r.objectType === "planning_block" ? r.objectId : null);

  if (taskId) {
    return {
      title: ctx.taskMap[taskId]?.title || r.title?.trim() || "Task",
      kindLabel: "Task",
    };
  }
  if (blockId) {
    const block = ctx.blocks.find((b) => b.id === blockId);
    return {
      title:
        (block ? ctx.taskMap[block.taskId]?.title : undefined) ||
        r.title?.trim() ||
        "Scheduled task",
      kindLabel: "Task",
    };
  }

  return {
    title: r.title?.trim() || "Reminder",
    kindLabel: "Reminder",
  };
}
