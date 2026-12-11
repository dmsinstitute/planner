/**
 * Shared MCP tool catalog + LLM-facing instructions.
 * Descriptions are intentionally imperative — agents often ignore vague tools.
 */

export const SERVER_NAME = "dms-planner";

/**
 * Injected via initialize.instructions and get_planner_instructions.
 * Keep this short, imperative, and impossible to misread as optional.
 */
export const SERVER_INSTRUCTIONS = `DMS Planner MCP — LIVE DATA TOOLS (not documentation)

You are connected to the user's real DMS Planner database via these tools.
The API must be running (localhost:8787). Prefer these tools over guessing,
editing SQLite by hand, or inventing task IDs.

MANDATORY — when the user asks to add / create / remember / jot a task or todo:
  → Call create_task immediately with { "title": "..." }.
  → Do NOT only describe the task in chat.
  → Do NOT say you "would" create it — actually call the tool.
  → Do NOT open the web UI or write files instead.
  → After the tool returns, confirm with the created task id and title.

MANDATORY — when the user asks what tasks they have / what's on their list:
  → Call list_tasks (or get_task for one id). Do not invent a list.

MANDATORY — when the user asks to complete / finish / check off a task:
  → Call complete_task with the task id (list_tasks first if id unknown).

MANDATORY — when the user asks to schedule / block time for a task:
  → Call schedule_task with taskId + startTime + endTime (ISO-8601).
  → calendarId is optional (defaults to Planning calendar).

Optional but preferred:
  → create_note for notes/knowledge (not task descriptions).
  → create_project / list_projects when talking about projects.
  → find_free_time before inventing a schedule slot.

If a tool fails with connection refused: tell the user to run \`npm run dev:api\`, then retry.
`;

export type McpToolDef = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
};

const emptyObject = {
  type: "object",
  properties: {},
  additionalProperties: false,
} as const;

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: "get_planner_instructions",
    description:
      "REQUIRED FIRST READ for agents new to this server. Returns the mandatory " +
      "rules for using DMS Planner tools (when you MUST call create_task, list_tasks, etc.). " +
      "Call this if you are unsure whether to use a tool.",
    inputSchema: emptyObject,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "list_projects",
    description:
      "List the user's real projects. Call this when they ask about projects or before " +
      "attaching a task to a project. Do not invent project names or ids.",
    inputSchema: emptyObject,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_project",
    description: "Fetch one project by id from DMS Planner.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Project id" } },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "create_project",
    description:
      "Create a real project in DMS Planner. Call when the user asks to create/start a project.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string", nullable: true },
        priority: { type: "integer", minimum: 1, maximum: 5 },
        targetDate: { type: "string", description: "ISO datetime" },
      },
      required: ["name"],
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "list_tasks",
    description:
      "List open tasks from the live database. Call whenever the user asks what they need to do, " +
      "what's on their list, or which tasks exist. NEVER invent a task list in prose instead of calling this.",
    inputSchema: emptyObject,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_task",
    description: "Fetch one task by id from DMS Planner.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "create_task",
    description:
      "CREATE A REAL TASK in DMS Planner (goes to Inbox unless projectId/folderId is set). " +
      "YOU MUST CALL THIS TOOL when the user says things like: " +
      "'add a task', 'create a todo', 'remind me to', 'put on my list', 'new task', 'add to planner'. " +
      "Required argument: title (string). Optional: description, priority (1=highest…5=lowest), " +
      "dueAt (ISO-8601), estimatedMinutes, projectId, folderId. " +
      "FORBIDDEN: only acknowledging in chat without calling this tool. " +
      "Example: create_task({ \"title\": \"Email landlord about lease\" })",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Short task title — the only required field",
          minLength: 1,
        },
        description: {
          type: "string",
          description: "Optional longer notes (not a substitute for a Note page)",
          nullable: true,
        },
        projectId: {
          type: "string",
          description: "Optional project id from list_projects",
          nullable: true,
        },
        folderId: {
          type: "string",
          description: "Optional folder id; omit to use Inbox",
          nullable: true,
        },
        parentTaskId: {
          type: "string",
          description: "Optional parent task id to create this task as a subtask",
          nullable: true,
        },
        priority: {
          type: "integer",
          minimum: 1,
          maximum: 5,
          description: "1=highest urgency, 5=lowest (default 4)",
        },
        estimatedMinutes: {
          type: "integer",
          minimum: 1,
          description: "Optional time estimate in minutes",
          nullable: true,
        },
        dueAt: {
          type: "string",
          description: "Optional due datetime ISO-8601",
          nullable: true,
        },
      },
      required: ["title"],
      additionalProperties: true,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "list_subtasks",
    description:
      "List direct subtasks for a parent task by parentTaskId.",
    inputSchema: {
      type: "object",
      properties: {
        parentTaskId: {
          type: "string",
          description: "Parent task id",
        },
      },
      required: ["parentTaskId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "update_task",
    description:
      "Update an existing task. Pass id plus any fields to change. Call when the user edits a task.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        description: { type: "string", nullable: true },
        status: {
          type: "string",
          enum: ["todo", "in_progress", "waiting", "completed", "cancelled"],
        },
        priority: { type: "integer", minimum: 1, maximum: 5 },
        dueAt: { type: "string", nullable: true },
        projectId: { type: "string", nullable: true },
        folderId: { type: "string", nullable: true },
        estimatedMinutes: { type: "integer", nullable: true },
      },
      required: ["id"],
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "complete_task",
    description:
      "Mark a task completed in the live database. Call when the user says done/finished/complete/check off. " +
      "Requires task id — call list_tasks first if you only have the title.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "list_notes",
    description:
      "List notes. Use for knowledge pages — not for task checklists (use list_tasks).",
    inputSchema: emptyObject,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "create_note",
    description:
      "Create a markdown note/page. Call for long-form knowledge. For a short actionable todo, use create_task instead.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        content: { type: "string" },
        projectId: { type: "string", nullable: true },
        folderId: { type: "string", nullable: true },
      },
      required: ["title"],
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "update_note",
    description: "Update a note title and/or content by id.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        content: { type: "string" },
      },
      required: ["id"],
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "list_events",
    description: "List calendar events in an optional ISO start/end range.",
    inputSchema: {
      type: "object",
      properties: {
        start: { type: "string", description: "ISO range start" },
        end: { type: "string", description: "ISO range end" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "create_event",
    description:
      "Create a calendar event (not a planning block). Calendar must allow agent write.",
    inputSchema: {
      type: "object",
      properties: {
        calendarId: { type: "string" },
        title: { type: "string" },
        startTime: { type: "string" },
        endTime: { type: "string" },
        description: { type: "string", nullable: true },
      },
      required: ["calendarId", "title", "startTime", "endTime"],
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "update_event",
    description: "Update a calendar event by id.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        startTime: { type: "string" },
        endTime: { type: "string" },
      },
      required: ["id"],
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "find_free_time",
    description:
      "Find free slots in a range before scheduling. Call this instead of guessing availability.",
    inputSchema: {
      type: "object",
      properties: {
        start: { type: "string" },
        end: { type: "string" },
        durationMinutes: { type: "integer", minimum: 1, default: 60 },
      },
      required: ["start", "end"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "schedule_task",
    description:
      "Schedule an existing task as a PlanningBlock on the calendar. " +
      "Call when the user wants to block time / put a task on the calendar. " +
      "Required: taskId, startTime, endTime (ISO). calendarId optional (Planning calendar default).",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        calendarId: { type: "string" },
        startTime: { type: "string" },
        endTime: { type: "string" },
      },
      required: ["taskId", "startTime", "endTime"],
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "move_task",
    description: "Move a planning block to a new start/end time.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Planning block id" },
        blockId: { type: "string", description: "Alias for id" },
        startTime: { type: "string" },
        endTime: { type: "string" },
      },
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "unschedule_task",
    description: "Delete a planning block (unschedule). Does not delete the task.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        blockId: { type: "string" },
      },
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "create_reminder",
    description:
      "Create a reminder for a task/planning block, or a standalone reminder with a title (not a task).",
    inputSchema: {
      type: "object",
      properties: {
        fireAt: { type: "string" },
        title: {
          type: "string",
          description: "Standalone reminder text (when not tied to a task)",
        },
        taskId: { type: "string" },
        planningBlockId: { type: "string" },
        minutesBefore: { type: "integer", nullable: true },
      },
      required: ["fireAt"],
      additionalProperties: true,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "work_status",
    description:
      "Read the live Work Mode timer: idle / running / paused, elapsed time, and today/week totals vs goals.",
    inputSchema: emptyObject,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "start_work",
    description:
      "Start the Work Mode timer immediately. Optionally pass taskId to link a planner task (timer still starts first).",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string", description: "Optional task to link" },
        note: { type: "string" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "pause_work",
    description:
      "Pause Work Mode. Closes the current interval (paused time does not count) and writes a calendar work block.",
    inputSchema: emptyObject,
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "resume_work",
    description: "Resume a paused Work Mode session (starts a new active interval).",
    inputSchema: emptyObject,
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "stop_work",
    description:
      "Stop the current Work Mode session, update totals, and create calendar block(s) for closed intervals.",
    inputSchema: emptyObject,
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: "work_timesheet",
    description:
      "Payroll timesheet for a day, week, pay period, or custom date range. Use when the user asks for hours worked.",
    inputSchema: {
      type: "object",
      properties: {
        view: {
          type: "string",
          enum: ["day", "week", "pay_period", "custom"],
        },
        start: { type: "string", description: "YYYY-MM-DD" },
        end: { type: "string", description: "YYYY-MM-DD (custom view)" },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

export const MCP_PROMPTS = [
  {
    name: "add_task",
    description:
      "Force the agent to create a real DMS Planner task via create_task (not chat-only).",
    arguments: [
      {
        name: "title",
        description: "Task title",
        required: true,
      },
      {
        name: "details",
        description: "Optional description / due / priority hints",
        required: false,
      },
    ],
  },
  {
    name: "planner_rules",
    description: "Inject mandatory DMS Planner MCP usage rules into context",
    arguments: [],
  },
];

export function promptMessages(
  name: string,
  args: Record<string, string>,
): { role: "user" | "assistant"; content: { type: "text"; text: string } }[] {
  if (name === "planner_rules") {
    return [
      {
        role: "user",
        content: { type: "text", text: SERVER_INSTRUCTIONS },
      },
    ];
  }
  if (name === "add_task") {
    const title = args.title?.trim() || "(missing title)";
    const details = args.details?.trim();
    return [
      {
        role: "user",
        content: {
          type: "text",
          text:
            `Add this as a REAL task in DMS Planner using the create_task MCP tool now.\n` +
            `Title: ${title}\n` +
            (details ? `Details: ${details}\n` : "") +
            `Do not only reply in chat — call create_task, then confirm the returned id.`,
        },
      },
    ];
  }
  return [
    {
      role: "user",
      content: { type: "text", text: `Unknown prompt: ${name}` },
    },
  ];
}
