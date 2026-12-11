import type { SearchResult } from "./models";

export type HelpArticle = {
  id: string;
  title: string;
  summary: string;
  keywords: string;
  category?: string;
  steps?: string[];
  notes?: string[];
};

export const HELP_ARTICLES: HelpArticle[] = [
  // ── Getting Started ──────────────────────────────────────────────
  {
    id: "getting-started",
    title: "Getting started — the five pillars",
    summary:
      "Planner is built on five pillars: Projects (goals), Tasks (work), Calendar (what's happening), Planner (when you'll do it), and Notes (knowledge). Work Mode timesheets are always on.",
    category: "Getting Started",
    keywords:
      "getting started overview pillars projects tasks calendar planner notes work introduction guide tour what is dms",
    steps: [
      "Projects → what am I accomplishing? Group related tasks under a project; projects can belong to a Goal and a Life Area.",
      "Tasks → what needs doing? Capture everything in Tasks, organize with folders and smart lists, then schedule from Planner.",
      "Calendar → what is already happening? Meetings and events live here (including synced Google calendars). Read-only grid with Day/Week/Month.",
      "Planner → when will I do it? Drag tasks from the Unscheduled pile onto the timeline to create Planning Blocks. Unschedule anytime.",
      "Notes → knowledge with the work. Markdown pages and Excalidraw boards organized in notebooks, linked to projects and tasks.",
      "Work Mode is always on: Start / Pause / Stop real work time from the header. Paused time does not count. Closed intervals become calendar blocks and a copyable timesheet.",
    ],
    notes: [
      "Scheduling lives in PlanningBlock, not on Task. Tasks are never converted into calendar events.",
      "Settings → Modules lets you turn optional surfaces on/off. Tasks, Calendar, Planner, and Work are always available.",
    ],
  },
  {
    id: "navigation-layout",
    title: "Navigation and layout",
    summary:
      "Sidebar on desktop, bottom tabs + drawer on phone/tablet. Collapse or reorder the sidebar in Settings.",
    category: "Getting Started",
    keywords:
      "navigation sidebar layout tabs drawer menu collapse reorder phone tablet desktop compact responsive rail",
    steps: [
      "Desktop: left sidebar with collapsible rail. Use the collapse button at the top/bottom of the sidebar.",
      "Phone/tablet: bottom tabs (Tasks · Calendar · Plan · Notes · More). Tap More for secondary screens. Tablet also has a Menu drawer.",
      "Settings → General · Navigation → Allow dragging to reorder menu items (off by default so clicks don't start a drag).",
      "MoreSheet on phone lists every enabled module plus Settings and Help.",
    ],
    notes: [
      "Home route is /planner by default; on iPad with Notes enabled it opens to /notes (Notes-first).",
      "A live timer chip appears under Work in the sidebar when Work Mode is running or paused, or under Time when the legacy per-task timer is running.",
    ],
  },
  {
    id: "data-locality",
    title: "Local vs cloud data",
    summary:
      "Local (guest) saves in this browser only. Signing in uses a separate cloud copy on the API/SQLite. Clearing site data erases Local.",
    category: "Account & Sync",
    keywords:
      "local cloud guest offline indexeddb sync separate copy sign in sign out storage persistence backup this device privacy",
    steps: [
      "Open the app without signing in → Local mode (header shows 'Local · This device · not signed in').",
      "Sign in → cloud mode (SQLite on the API). Your Local data stays in the browser; it is not imported.",
      "Sign out → returns to the separate Local copy on this device.",
    ],
    notes: [
      "Clearing browser/site data deletes IndexedDB → Local tasks/notes vanish. Use Settings → Local backup to save a zip or a folder snapshot, or Download all as .md from Notes.",
      "Features that need the API do not work in Local: Google Calendar sync, push notifications, collaboration sharing, and Franklin sync.",
      "See docs/LOCAL_FIRST.md for the full split and api/session vs api/local details.",
    ],
  },
  {
    id: "platforms",
    title: "Platforms — iPad, Android, Ubuntu",
    summary:
      "Same account, different jobs: iPad PWA is the Notes studio, Android is a companion, Ubuntu Tauri is a desktop shell.",
    category: "Account & Sync",
    keywords:
      "platform ipad ios pwa android ubuntu tauri desktop install home screen safari notes studio companion expo standalone",
    steps: [
      "iPad Safari PWA (Notes studio): Open planner.dmsinstitute.org → Share → Add to Home Screen → open from the icon. Best for long-form notes and boards.",
      "Web on desktop: full product with keyboard shortcuts (/, N, T, C, P).",
      "Ubuntu Tauri: desktop shell around the same web UI (see apps/ubuntu/README.md).",
      "Android Expo: phone companion for Today / Capture / Schedule (not a full Notes IDE).",
    ],
    notes: [
      "On iPhone/iPad, notifications require the Home Screen app, not a Safari tab. Tap Enable once inside the installed app.",
      "Dev: npm run dev:web on :5173 (LAN for iPad), npm run dev:api on :8787. See docs/PLATFORMS.md.",
    ],
  },
  // ── Search & Shortcuts ───────────────────────────────────────────
  {
    id: "search",
    title: "Search",
    summary: "Press / to search tasks, notes, settings, and this help.",
    category: "Shortcuts & Search",
    keywords:
      "slash overlay find search completed deleted trash settings help documentation query filter",
    steps: [
      "Press / anywhere (when you aren't typing in a field) to open Search. Type to match titles, notes, settings sections, and Help articles.",
      "Results link directly to the item or highlight the matching Settings/Help section.",
      "Toggle whether completed and deleted tasks appear: Settings → Tasks → Include completed/deleted tasks in search (off by default).",
    ],
    notes: [
      "Esc closes the overlay. On /search route the overlay auto-opens.",
      "Help and Settings results use the /help#id and /settings#id anchors and flash the section.",
    ],
  },
  {
    id: "keyboard-shortcuts",
    title: "Keyboard shortcuts",
    summary:
      "Global keys: / Search, T Quick Add task, R Quick Add reminder, C Calendar, P Projects, O Notes, Esc close. T also goes to Tasks when Quick Add is off.",
    category: "Shortcuts & Search",
    keywords:
      "keyboard shortcuts hotkeys slash t r c p o esc keys bindings quick add search tasks calendar projects notes n",
    steps: [
      "/ — open Search (not while typing in an input).",
      "T — Quick Add task (when Quick Add is enabled in Settings → Tasks; otherwise goes to Tasks). R — Quick Add reminder. N also works for tasks as a legacy alias.",
      "Quick Add shows two tabs: Task (creates in Inbox) and Reminder (title + time). You can switch tabs inside the modal or use the T/R buttons in the sidebar.",
      "C — go to Calendar.  P — go to Projects (if Projects module on).  O — go to Notes (if Notes on). Esc — close Search, Quick Add, or More sheet.",
      "Calendar day grid: Ctrl/Cmd + wheel to zoom. Notes editor/board: Esc to exit fullscreen. Flashcards review: Space/Enter flips, 1-4 grades. AAC input: Enter commits whole draft, Space commits word, Backspace deletes last token.",
    ],
    notes: [
      "Most shortcuts are disabled while typing in a text field or when modifier keys (Ctrl/Cmd/Alt/Meta) are held.",
      "Phone FAB gesture has no keyboard equivalent — on desktop use T for tasks and R for reminders, or click the T/R buttons in the left menu.",
    ],
  },
  {
    id: "quick-add",
    title: "Quick Add — tasks and reminders",
    summary:
      "Quick Add creates either a task (Inbox) or a reminder (with a time). Use the sidebar T/R buttons, press T/R, or drag the + on mobile.",
    category: "Tasks",
    keywords:
      "quick add plus fab reminder task inbox drag gesture mobile floating button t r n shortcut capture",
    steps: [
      "Open Quick Add: click T (Task) or R (Reminder) in the left menu's Quick Add row, or press T for Task / R for Reminder, or drag the + on phone/tablet.",
      "On phone/tablet, press and hold the +: drag up-right → Task, drag up-left → Reminder; a tap without dragging opens the Task tab.",
      "In the modal, switch tabs at the top: Task (title only → Inbox, estimate from Settings) or Reminder (title + When, default +30 min).",
      "Add — the item appears immediately; close with Esc or Cancel.",
    ],
    notes: [
      "Turn Quick Add off under Settings → Tasks → Show Quick Add.",
      "You can also create reminders from the Reminders page; tasks from Tasks → Add a task. N still works as a legacy alias for T.",
    ],
  },
  {
    id: "quick-add-fab",
    title: "Quick add from the + button (mobile gesture)",
    summary:
      "On a phone, drag the + up-right for a task or up-left for a reminder. A tap opens Quick Add.",
    category: "Tasks",
    keywords:
      "plus fab quick add inbox reminder drag gesture mobile floating button n shortcut capture",
    steps: [
      "On a phone or tablet, press and hold the + in the lower right.",
      "Drag up and right, then let go, to add a task to Inbox.",
      "Drag up and left, then let go, to add a reminder (title and time).",
      "A tap without dragging opens Quick Add on the Task tab. On desktop, click T/R in the left menu or press T/R.",
    ],
    notes: ["Turn the button off under Settings → Tasks → Show Quick Add."],
  },
  // ── Tasks ────────────────────────────────────────────────────────
  {
    id: "tasks-overview",
    title: "Tasks — overview",
    summary:
      "Tasks are the atomic work unit. Capture in Inbox, file in folders, smart-list by due/unscheduled, then schedule on Planner. Each task has priority, estimate, due date, and subtasks.",
    category: "Tasks",
    keywords:
      "tasks overview capture inbox todo work item priority estimate due date folder project subtasks",
    notes: [
      "A task never becomes a calendar event. When you schedule it, Planner creates a separate PlanningBlock that references the task.",
      "Work Mode (real time) and legacy per-task timers are independent — a task can be completed without ever being timed.",
    ],
  },
  {
    id: "tasks-capture",
    title: "Capture tasks — quick add and Inbox",
    summary:
      "Quick-add at the top of Tasks: title + estimate + due date. Defaults come from Settings → Tasks.",
    category: "Tasks",
    keywords:
      "capture quick add inbox create task title estimate minutes due date today reminder",
    steps: [
      "In Tasks, type a title in the Add a task field.",
      "On desktop, optionally set Estimated minutes (prefilled from Settings → Default estimate, default 60) and Due date (Today shortcut).",
      "Press Add. The task lands in the current folder (or Inbox if you're on a smart list). A default 15-minutes-before reminder is added if a due date is set.",
      "On phone the bar is compact (Add a task + +). Full fields are inside the Edit modal.",
    ],
    notes: [
      "Change the default estimate anytime: Settings → Tasks → Default estimate (1–1440 min).",
      "Quick Add is also available as Floating + (drag gesture) and the N shortcut when enabled.",
    ],
  },
  {
    id: "tasks-smart-lists",
    title: "Smart lists and search",
    summary:
      "Inbox · Today · Upcoming · Unscheduled · Completed · Archive. Selecting a folder hides the smart filter and shows that folder instead.",
    category: "Tasks",
    keywords:
      "smart lists inbox today upcoming unscheduled completed archive filter search query overdue",
    steps: [
      "Tap a pill at the top: Inbox, Today, Upcoming (future due), Unscheduled (has remaining time), Completed, Archive.",
      "On desktop, use the Search tasks… field to filter by title/content within the selected list.",
      "Overdue tasks show the due label in red when status is still open and not archived.",
      "Switching to a folder (left tree) clears the smart filter — you see only that folder's tasks (and optionally descendants).",
    ],
    notes: ["Completed and Archive are separate smart lists; Archive only shows archived tasks."],
  },
  {
    id: "tasks-folders",
    title: "Folders — organize and nest",
    summary:
      "Folders group tasks. Nest up to a depth limit, include tasks from subfolders when enabled, move by drag or dropdown, reorder and rename.",
    category: "Tasks",
    keywords:
      "folders nesting depth tree organize move drag reorder rename delete include descendants parent child hierarchy inbox",
    steps: [
      "Create: Folder tree → Create / New folder (prompts for name). Subfolder via the + on a folder row.",
      "Move: drag a task onto Inbox or a folder (desktop), or pick Folder in the Edit modal; on phone use the folder select. Folders themselves can be dragged to reparent.",
      "Reorder: drag folder rows to change sort; depth is limited by Settings → Tasks · Folders → Maximum folder nesting depth (default 7, 1–20).",
      "Toggle Settings → Tasks · Folders → Include tasks from subfolders to show nested tasks when a parent folder is selected (off shows only that folder).",
      "Delete: confirm removes the folder and all subfolders; tasks inside are unassigned (not deleted).",
      "Show project/folder path badge: Settings → Tasks · Folders → Show project / folder path on tasks and blocks.",
    ],
    notes: [
      "Root folders count as depth 1. The limit is saved to your account and enforced on create/move.",
      "Inbox is a special folder (isInbox). Moving there clears folderId to the Inbox id.",
      "Task row accent color can be set per-folder in Settings → Entity colors.",
    ],
  },
  {
    id: "tasks-subtasks",
    title: "Subtasks",
    summary:
      "Break a task into checklist steps. Inline add under the row, progress badge, and management inside the Edit modal.",
    category: "Tasks",
    keywords:
      "subtasks checklist children parent subtask progress badge expand inline add hierarchy tree",
    steps: [
      "Click the ▶ chevron on a row to expand/collapse its subtasks. The badge shows completed/total.",
      "Add: type in the 'Add a subtask…' field under the parent (inherits the parent's folder/project).",
      "Edit: open the parent → Edit modal → Subtasks section (completed/total) → check, click title to edit the subtask, or × to delete.",
      "Only top-level tasks show the chevron; subtasks cannot have their own subtasks in this view.",
    ],
    notes: [
      "Progress rolls up from the parent's subtaskProgress (completed/total).",
      "Deleting a parent does not automatically delete subtasks — remove them individually if needed.",
    ],
  },
  {
    id: "tasks-editing",
    title: "Edit a task — detail modal",
    summary:
      "Title, description, priority 1–4, estimate, due date, folder, and reminders. Also manage subtasks there.",
    category: "Tasks",
    keywords:
      "edit task modal detail title description priority urgent high medium low estimate due date folder reminder subtasks",
    steps: [
      "Click the task title (or Edit) to open the modal.",
      "Set: Priority 1 Urgent → 4 Low, Est. minutes, Due date (date picker with Today/Clear), Folder (indented dropdown), Primary reminder minutes-before (empty = none).",
      "Save. The row updates immediately; due color, folder tag, and location path refresh.",
    ],
    notes: [
      "Description preview (96 chars) shows on the row when present; open the modal to see the full description.",
      "Franklin-generated tasks show a 'generated' badge; complete is gated (see Franklin help).",
    ],
  },
  {
    id: "tasks-drag-move",
    title: "Move tasks by dragging",
    summary:
      "On desktop, drag a task card onto Inbox or a folder in the left tree to refile it.",
    category: "Tasks",
    keywords:
      "drag move file folder desktop inbox task card refile drop",
    steps: [
      "Hover a task row and drag from anywhere on the card (hint: 'Drag onto a folder in the sidebar to move').",
      "Drop on Inbox or a highlighted folder row. The card briefly shows is-dragging state; the tree shows drop-target.",
      "If the destination is the same folder, nothing happens.",
    ],
    notes: [
      "Drag is disabled on phone and narrow tablet — use the Folder select in Edit or the mover dropdown on each task row.",
      "Reminders and Notes have the same drag-to-folder pattern.",
    ],
  },
  {
    id: "tasks-priorities-estimates",
    title: "Priorities, estimates, and due dates",
    summary:
      "Priority 1–4 drives attention; estimatedMinutes drives Planner's budget bar; dueAt drives Today/Upcoming/Overdue.",
    category: "Tasks",
    keywords:
      "priority estimate estimated minutes budget due date dueAt overdue scheduled remaining inbox",
    steps: [
      "Pick priority in Edit (1 Urgent, 2 High, 3 Medium, 4 Low). It's stored as 1–4 and shown as a dot/label in some views.",
      "Estimated minutes is the task's budget. Leave blank to use Settings → Default estimate (default 60). Planner shows used vs remaining from scheduled blocks.",
      "Due date: use the date picker or Today button. Clear removes it. Overdue styling appears when dueAt is before today.",
      "Planner treats a task as unscheduled when remainingMinutes > 0 (budget minus the sum of scheduled+completed block durations). Minimum slice is 15 minutes (PLANNING_SNAP_MINUTES).",
    ],
    notes: [
      "Edit → Primary reminder minutes-before only fires if dueAt is set (calculated as fireAt = dueAt − minutesBefore).",
      "Additional per-task reminders (multiple) are also dueAt-based (see next article).",
    ],
  },
  {
    id: "tasks-estimate-presets",
    title: "Quick estimate options",
    summary:
      "One-tap lengths: 15m, 30m, 60m, 2h, 3h by default. Tap a chip to set minutes; edit the list in Settings.",
    category: "Tasks",
    keywords:
      "quick estimate presets 15 30 60 120 180 minutes duration chips options editable settings",
    steps: [
      "When creating or editing a task, tap a preset chip (15m · 30m · 60m · 2h · 3h) to fill the minutes field instantly. You can still type any number.",
      "Quick Add, the Tasks quick-add bar, and the Edit modal all show the same chips.",
      "Change them in Settings → Tasks → Quick estimate options. Enter comma-separated minutes (e.g. 15, 30, 60, 120, 180), then Save. Up to 8 values, each 5–1440.",
    ],
    notes: [
      "Presets are saved to your account (taskEstimatePresets) and sync to every device; defaults are 15, 30, 60, 120, 180.",
      "Use Reset in Settings to restore the defaults.",
    ],
  },
  {
    id: "tasks-multiple-reminders",
    title: "Multiple reminders per task",
    summary:
      "When enabled, attach several offset reminders to a task — each fires a set number of minutes before the due date.",
    category: "Tasks",
    keywords:
      "multiple reminders per task add offset minutes before due date notification alert",
    steps: [
      "Enable Settings → Modules → Multiple task reminders (off by default).",
      "Open Edit for a task that has a due date. Expand Additional reminders.",
      "Type minutes-before (e.g. 30) and click Add. The list shows '30 minutes before' with Remove per row. Use a due date first — without one, Add is disabled and a hint explains.",
    ],
    notes: [
      "These are objectType task reminders (fireAt = dueAt − minutesBefore). Deleting the task reminder does not affect the primary reminderMinutesBefore field until you Save.",
      "The same reminder system appears on Planner's reminder strip and on the Reminders page (for standalone reminders).",
    ],
  },
  {
    id: "tasks-archive-delete",
    title: "Archive, delete, and restore tasks",
    summary:
      "Archive hides, Delete soft-deletes to Trash, Restore brings it back, Purge is permanent. Use search toggles to include trashed items.",
    category: "Tasks",
    keywords:
      "archive delete trash restore purge soft delete deleted recover permanently",
    steps: [
      "In Tasks: Archive (hides from active lists) or Delete (soft-delete to Trash).",
      "Open Settings → Trash (or /trash) to see Trash. Each row shows deletedAt: Restore or Delete permanently (confirm).",
      "To surface deleted tasks in global search, enable Settings → Tasks → Include deleted tasks in search.",
    ],
    notes: [
      "Completed tasks can be included in search via Settings → Tasks → Include completed tasks in search (both off by default).",
      "Folder delete never deletes tasks — they become unassigned.",
    ],
  },
  {
    id: "tasks-timers",
    title: "Per-task timers (optional Time module)",
    summary:
      "When the Time module is on, each task has a Start/Stop timer that writes TimeEntry rows. This is separate from Work Mode.",
    category: "Work & Time",
    keywords:
      "per task timer start stop time tracking estimate vs actual minutes time entries legacy time module",
    steps: [
      "Enable Settings → Modules → Time Tracking (optional; default off). Work Mode remains always on independently.",
      "On a task row or detail, use Start timer / Stop timer. The nav shows a pulse chip with elapsed minutes.",
      "Open /time to see Running, today's Open tasks (40 max), the day/week/project report, and history (last 50) with edit minutes/note or delete.",
    ],
    notes: [
      "Time entries belong to a taskId + startedAt/endedAt + minutes + note. Refresh polls every 30 seconds.",
      "Work Mode intervals are not time entries — they are WorkSession/WorkInterval objects on a dedicated Work calendar (see Work help).",
    ],
  },
  // ── Calendar & Planner ───────────────────────────────────────────
  {
    id: "planning-calendar",
    title: "Planning calendar vs meetings",
    summary:
      "Meetings come from your Google calendars. Time you block on tasks lives on the Planning calendar.",
    category: "Calendar & Planner",
    keywords: "planning block task schedule meetings vs plan google calendar planning calendar scheduled",
    notes: [
      "Google events (invites, holidays, shared calendars) show on Calendar when that calendar is visible.",
      "Dragging a task onto Planner creates a Planning block. Those sync to a Google calendar named Planning — they are not duplicated as regular calendar events.",
    ],
  },
  {
    id: "calendar-overview",
    title: "Calendar — overview",
    summary:
      "Calendar shows meetings (CalendarEvents) plus your Planning blocks on one timeline. Events are read-only; blocks are draggable. Day/Week/Month views with sync.",
    category: "Calendar & Planner",
    keywords:
      "calendar overview events meetings planning blocks timeline day week month views sync google planning block",
    notes: [
      "Calendar and Planner share the same underlying block model; blocks are PlanBlocks on the Planning calendar.",
      "All-day events have a dedicated AllDayLane strip above the hourly grid.",
    ],
  },
  {
    id: "calendar-views-nav",
    title: "Calendar views and navigation",
    summary:
      "Day / Week / Month switcher, Prev/Next, Today, and a mini-calendar jump. On phone, Week collapses to Day.",
    category: "Calendar & Planner",
    keywords:
      "calendar views day week month navigation prev next today mini calendar jump phone compact switch",
    steps: [
      "Use the Day / Week / Month segment at the top. Phone forces Day.",
      "Arrow buttons step by the current view (1 day, 7 days, ~30 days). Today jumps to today.",
      "Open the mini-calendar popover to jump to any date. In Month, clicking a day switches to Day view for that date.",
      "On Month, grid shows 42 cells with weekday headers, day numbers, and 2–3 chips per day; past/today styling helps scanning.",
    ],
  },
  {
    id: "calendar-zoom-scroll",
    title: "Calendar zoom and scroll",
    summary:
      "Zoom changes row height; Ctrl/Cmd+wheel zooms too. Timeline scroll start is configurable.",
    category: "Calendar & Planner",
    keywords:
      "calendar zoom scroll wheel ctrl cmd hour height timeline scroll hour settings",
    steps: [
      "Use − / + controls near the timeline to step zoom; label shows current scale. Or hold Ctrl/Cmd and wheel over the grid.",
      "Settings → Calendar & Planner → Timeline starts at sets the hour (0–23, default 8) the grid scrolls to on open.",
      "Settings → Calendar & Planner → Lines between hours (minor ticks) adds lighter mid-hour lines: 0/2/4/6/12 per hour — also controls drag snap (e.g. 2/hour → 30-min snap).",
      "Zoom choice is persisted to your account (uiPrefs.calendarZoom).",
    ],
    notes: ["Both Calendar and Planner day/week grids share the zoom, ticks, and scroll settings."],
  },
  {
    id: "calendar-create-events",
    title: "Create and manage events",
    summary:
      "Create meetings on any calendar except the Planning calendar. Click a block or event to see details.",
    category: "Calendar & Planner",
    keywords:
      "create event meeting add calendar event title schedule picker calendar select location all day time",
    steps: [
      "Click Create event (top bar) — choose title, date/time via the EventSchedulePicker, and target calendar (excludes Planning). Save.",
      "Click an empty slot on the day/week grid's gutter to start at that hour; or click any event/block chip to open its modal.",
      "Event modal shows title, times, location, meeting URL (Join + raw link), description (plain text), and Delete. Delete soft-deletes to Trash.",
      "Trend the day's NowLine and all-day lane; hover a block to see its time even when Settings → Show time on scheduled blocks is off.",
    ],
    notes: [
      "If you have no calendars yet, the first primary calendar is used.",
      "Planning blocks that share an externalEventId with an event are deduped — the event is hidden because the block already represents it.",
    ],
  },
  {
    id: "calendar-meetings",
    title: "Meeting URLs and all-day events",
    summary:
      "Events may include a location and a meetingUrl (Join button). All-day events sit in the AllDayLane strip.",
    category: "Calendar & Planner",
    keywords:
      "meeting url join link location all day lane allday all-day videocall invite",
    steps: [
      "When creating/editing an event, set Location and Meeting URL. In the modal, Join opens the link in a new tab.",
      "All-day (allDay) events render in the top AllDayLane, not the hourly grid — same as Google all-day invariants/holidays.",
      "Switch Settings → Calendar & Planner → Show time on scheduled blocks to print start–end text inside each block (off by default — position already shows time).",
    ],
  },
  {
    id: "calendar-multi-select",
    title: "Calendar — multi-select and move",
    summary:
      "Ctrl (or Cmd) + click to select multiple planning blocks, then drag one to move all by the same amount.",
    category: "Calendar & Planner",
    keywords:
      "calendar multi select ctrl cmd click move multiple bulk drag same amount planning block selection",
    steps: [
      "On the Calendar day/week timeline, hold Ctrl (Windows/Linux) or Cmd (Mac) and click a planning block to add or remove it from the selection. Selected blocks get an accent outline.",
      "With 2+ selected, drag any selected block. It snaps as usual; all other selected blocks move by the same time delta (preserving durations and cross-day offsets).",
      "Release to commit — each block updates via the API. A banner shows the count; click Clear or press Esc to clear. Clicking empty timeline (without Ctrl) also clears.",
    ],
    notes: [
      "Only planning blocks (colored Plan blocks) are movable and multi-selectable; Google/readonly events are not.",
      "Selection is per view and resets on navigation; month view chips are not draggable.",
    ],
  },
  // ── Google Calendar ──────────────────────────────────────────────
  {
    id: "google-connect",
    title: "Connect or reconnect Google Calendar",
    summary:
      "Sign-in is not enough. Connect Calendar in Settings, then reconnect if sync expired.",
    category: "Account & Sync",
    keywords: "connect reconnect google calendar oauth invalid_grant expired token meetings",
    steps: [
      "Settings → Calendar · Google → Connect Google Calendar (or Reconnect).",
      "Use the same Google account you sign into Planner with.",
      "Allow Calendar access. After redirect, the first sync runs automatically.",
    ],
    notes: [
      "If Google says the app isn't verified, click Advanced → Go to DMS Planner. That's expected until Calendar is verified with Google.",
    ],
  },
  {
    id: "google-add-calendar",
    title: "Add another Google calendar to sync",
    summary:
      "Subscribe to the calendar in Google first, then Sync in Planner and turn its pill on.",
    category: "Account & Sync",
    keywords:
      "add extra another calendar google sync subscribe holiday work school shared other calendars import",
    steps: [
      "In Google Calendar (calendar.google.com), add or subscribe to the calendar so it appears under My calendars or Other calendars. Shared calendars you were invited to are already there once you accept.",
      "In Planner, open Settings → Calendar · Google and click Sync Google calendars (or Calendar → Sync). Wait a few seconds.",
      "Open Calendar. If you don't see a row of calendar names, go to Settings → Calendar & Planner and turn on 'Show synced calendars on Calendar page.'",
      "Click the new calendar's name so the pill is on. Events only show for calendars that are turned on.",
    ],
    notes: [
      "Planner pulls every calendar on your Google account that it can read. Calendars that only expose free/busy (not event titles) cannot be synced.",
      "If it still doesn't appear, confirm it shows in Google Calendar in the same Google account you connected, then Sync again.",
    ],
  },
  {
    id: "google-visible",
    title: "Show or hide a synced calendar",
    summary:
      "Visibility is the colored pills on the Calendar page, not a Google setting.",
    category: "Account & Sync",
    keywords: "hide show toggle calendar visible sources pills filter meetings",
    steps: [
      "Settings → Calendar & Planner → turn on 'Show synced calendars on Calendar page.'",
      "Open Calendar and click a calendar name to show or hide its events.",
    ],
    notes: ["Hiding a calendar only hides it in Planner. Sync still updates it in the background."],
  },
  {
    id: "google-unverified",
    title: "Google unverified app warning",
    summary:
      "Anyone can connect Calendar; Google shows a warning until the Calendar scope is verified.",
    category: "Account & Sync",
    keywords: "unverified unsafe advanced warning publish production oauth 100 users",
    notes: [
      "Sign in with Google (name and email) usually has no scary warning.",
      "Connect Calendar shows 'Google hasn't verified this app.' Click Advanced → Go to DMS Planner.",
      "Publishing the OAuth app to In production stops 7-day token expiry. Verification (demo video) is only needed to remove the warning and raise Google's ~100-user Calendar cap.",
    ],
  },
  {
    id: "google-sync-range",
    title: "Sync range and manual sync",
    summary:
      "Cloud sync pulls the last 14 days through the next 180 days and stays current in the background. Use Sync to refresh now.",
    category: "Account & Sync",
    keywords: "sync range manual refresh last 14 days next 180 background planning calendar push",
    steps: [
      "Settings → Calendar · Google → Sync Google calendars pulls the default range (14 days back / 180 forward). Calendar also syncs on page load via useAutoGoogleSync.",
      "If something is missing right now, click Sync. The message shows 'Synced X calendars · Y events' (or calendars skipped).",
      "Revoke anytime at myaccount.google.com/permissions → DMS Planner.",
    ],
    notes: [
      "If Calendar access expired (invalid_grant), the card shows 'Google Calendar access expired for email — Reconnect'. Reconnect with the same account.",
      "In Local mode Google sync is unavailable — it needs the API and OAuth client on the server.",
    ],
  },
  // ── Planner ──────────────────────────────────────────────────────
  {
    id: "planner-overview",
    title: "Planner — overview",
    summary:
      "Planner is the drag-to-schedule surface: Unscheduled pile on the side, timeline Day/Week, reminders below. Create Planning blocks by dropping.",
    category: "Calendar & Planner",
    keywords:
      "planner overview schedule unscheduled pile drag timeline planning block budget remaining tasks",
    notes: [
      "Planner and Calendar render the same blocks; Planner adds the Unscheduled pile and reminder strip.",
      "A task is 'unscheduled' when it has remainingMinutes > 0 (budget minus already-scheduled block minutes, min slice 15).",
    ],
  },
  {
    id: "planner-drag-schedule",
    title: "Schedule a task on Planner",
    summary:
      "Drag from the Unscheduled pile onto the day/week grid. The ghost follows your pointer; the insert preview shows start time and duration.",
    category: "Calendar & Planner",
    keywords:
      "planner schedule drag drop timeline unscheduled ghost preview start duration planning block",
    steps: [
      "Open Planner. The right (or bottom on phone) Unscheduled list shows tasks with remaining time and their budget/remaining (e.g. '60 min · 30 left').",
      "On desktop: drag a card onto the grid. On phone: long-press (~hold) a card until the ghost lifts, drag to the grid, auto-scroll at the edges, then release.",
      "Duration is the task's remainingMinutes (or estimated/default, min 15). The drop computes start hour from the grid and creates a PlanningBlock on the Planning calendar; optionals: reminderMinutesBefore.",
      "Not seeing a task? Check that it isn't archived/completed and that remaining > 0 — fully scheduled tasks leave the Unscheduled list.",
    ],
    notes: [
      "If there's no Planning calendar yet, scheduling no-ops until one exists.",
      "Snap grid matches Settings → Calendar & Planner → Lines between hours (2/hour → 30-min ticks).",
    ],
  },
  {
    id: "planner-unscheduled-budget",
    title: "Unscheduled budget and progress",
    summary:
      "Budget = estimatedMinutes or your default (60). Used = sum of non-cancelled block minutes. Remaining = max(0, budget − used). Progress bar fills with used/budget.",
    category: "Calendar & Planner",
    keywords:
      "planner budget remaining estimate progress bar used scheduled minutes unscheduled calculation",
    steps: [
      "Each unscheduled card shows budget (compact) and remaining, with a thin bar: used / budget, and a % label when partially scheduled.",
      "Fully scheduled tasks (remaining 0) disappear from Unscheduled; partially scheduled show remaining and stay draggable for the next slice.",
      "Change a task's estimate in Tasks → Edit to change its budget; the pile updates instantly.",
    ],
    notes: [
      "scheduledMinutes and remainingMinutes are derived server-side from PlanningBlocks; editing/deleting a block instantly recalculates them.",
      "A task split across multiple blocks shows 'Part of X · Y used, Z left' in its block modal.",
    ],
  },
  {
    id: "planner-blocks",
    title: "Planning blocks — move, resize, and unschedule",
    summary:
      "Click a block for actions, drag to move, snap-preview while dragging, ±30 minutes, Unschedule removes it, Mark done completes the task.",
    category: "Calendar & Planner",
    keywords:
      "planning block move drag resize unschedule mark done 30 minutes timer block modal scheduled",
    steps: [
      "Click any colored block on the timeline to open its modal: task title, location path, times, reminder line, and split info.",
      "Move: drag the block (desktop) along the grid; a semi-transparent preview shows the new start while snapping to ticks. Release to commit.",
      "Resize: ±30m buttons in the modal extend/shorten the block (server checks overlap).",
      "Unschedule: deletes the block — remaining minutes flow back to Unscheduled so you can place it again.",
      "Mark done / Done with this block: when the task is still open, completes the task or just acknowledges that slice (depends on task status).",
      "Timer button inside the modal starts the per-task timer when the Time module is on; otherwise see Work Mode.",
    ],
    notes: [
      "Hover a hidden block time area to reveal its time even when 'Show time on scheduled blocks' is off.",
      "Cancel a move by dropping out of the grid or pressing Esc before release.",
    ],
  },
  {
    id: "planner-reminders-strip",
    title: "Reminders on Planner",
    summary:
      "Below (phone) or aside (desktop) Planner shows upcoming reminders for visible tasks/blocks. Click to jump to the target.",
    category: "Reminders & Notifications",
    keywords:
      "planner reminders strip upcoming fireAt snooze openable target task event project standalone",
    steps: [
      "Reminders load from api.reminders; only current/future reminders are shown, up to 8 on phone, 24 on desktop.",
      "Each row shows subject + time (formatted with your 12h/24h setting). If the target block/event/task exists, the row is clickable to jump there.",
    ],
    notes: ["Standalone reminders live on the Reminders page (their own folders); task/block/project reminders attach to their object."],
  },
  // ── Projects & Goals ─────────────────────────────────────────────
  {
    id: "projects-overview",
    title: "Projects",
    summary:
      "Projects group related tasks and notes, can belong to a Goal and a Life Area, and show a progress bar from linked tasks.",
    category: "Projects & Goals",
    keywords: "projects overview create list progress tasks notes goal area life context franklin design",
    steps: [
      "Open /projects (or enable the Projects module). See status badge, area label, target date, and a progress bar (tasksCompleted/tasksTotal).",
      "Create: name + Life Area picker (uses the active AreaSwitcher). If the area is Franklin, optionally set Design ID + Endpoint (default http://localhost:8788). Name collisions are rejected.",
      "Tap a row to open /projects/:id → tabs: Overview, Tasks, Notes, Machine plan (when Franklin-linked), Activity.",
      "Filter the whole list by Life Area via the AreaSwitcher at the top; or by folder inside the detail.",
    ],
    notes: [
      "Projects are optional behind the projects toggle. They are the 'what am I accomplishing?' layer above Tasks.",
      "Franklin machine projects store only designId/endpoint/digests — geometry stays on the Franklin host.",
    ],
  },
  {
    id: "goals-overview",
    title: "Goals",
    summary:
      "Goals sit above projects. Link projects to aggregate task completion and track % progress to a target date.",
    category: "Projects & Goals",
    keywords: "goals overview create link projects progress target date status life area",
    steps: [
      "Enable Settings → Modules → Goals. Open /goals; create with name (+ optional life area from the area filter).",
      "Select a goal to see its bar (projects × progress) with 'tasksTotal/tasksCompleted' summary and its form: name, description, targetDate (noon iso), status (active/paused/completed/cancelled), Life Area.",
      "Link projects: Linked list → Unlink per row; Unlinked list → Link via api.projects.update({goalId}). Either save sticks.",
      "Save via Save; Delete requires confirm. List rows show badge + projects count + % bar.",
    ],
    notes: ["When the Areas module is off, goals show all areas; when on, the page filters by AreaSwitcher contextId."],
  },
  {
    id: "life-areas",
    title: "Life Areas / Contexts",
    summary:
      "Optional grouping for projects, goals, and tasks: Personal, Franklin, or custom job areas. Switch via AreaSwitcher.",
    category: "Projects & Goals",
    keywords: "life areas contexts personal franklin job custom area switcher filter engineering",
    steps: [
      "Enable Settings → Modules → Life areas.",
      "Open Settings → Life Areas to create/edit areas (Personal / Job / Franklin / Custom), pick colors and order, archive instead of delete.",
      "Use the AreaSwitcher (sidebar or top bar) to filter Projects, Goals, and Tasks by the active area. 'All' shows everything.",
    ],
    notes: [
      "Franklin is a built-in area kind (not the optional module) used for machine projects. Its tasks are source=generated.",
      "Context color is used in chips; archive hides it from pickers.",
    ],
  },
  {
    id: "franklin-sync",
    title: "Franklin (machine) sync",
    summary:
      "Franklin projects mirror a design's quality gates. Machine Plan → Sync pulls gates; passed become done, failed stay open with blocker/nextAction.",
    category: "Projects & Goals",
    keywords: "franklin machine sync gates design id endpoint fab ready digest passed failed vacuous override blocked",
    steps: [
      "Create a project linked to Life Area = Franklin, set Design ID + Endpoint on Overview.",
      "Open the Machine plan tab → Sync. Without a snapshot the API fetches from the endpoint (multiple URL patterns tried). The snapshot may include fab_ready, digest, and gates[].",
      "Digest match skips unless Force. Passed gates → task franklinState done & completed. Failed → open + blocker/nextAction. Vacuous → blocked (never auto-completed).",
      "To close a generated task yourself, use POST /api/tasks/:id/override {reason}; manual tasks close normally.",
      "Completing a Franklin project requires fab_ready + zero open vacuous/blocked generated gates.",
    ],
    notes: [
      "Franklin host geometry reference (STEP/STL) is not stored in Planner — only URL + id + gate ids.",
      "Sync is POST /api/projects/:id/franklin/sync with optional {force, snapshot}. See docs/FRANKLIN.md.",
    ],
  },
  // ── Notes ────────────────────────────────────────────────────────
  {
    id: "notes-overview",
    title: "Notes — overview",
    summary:
      "Notebooks → pages (Markdown) or boards (Excalidraw). Link projects, tags, wiki-links, and boards inline. Primary home on iPad.",
    category: "Notes",
    keywords: "notes overview notebooks pages boards markdown excalidraw wiki tags pinned project workspace",
    notes: [
      "Same screen shows rail (notebooks/tags), middle (pages list), right (editor). Collapsable panels persist per device.",
      "Guests store notes locally (IndexedDB); signed-in users store on SQLite via API. Sign-in does not import your Local notes.",
    ],
  },
  {
    id: "notes-notebooks-pages",
    title: "Notebooks and pages",
    summary:
      "Notebooks are folders (kind: note) with nesting limit. All notes and Pinned are special views. Pages are Markdown; boards are Excalidraw.",
    category: "Notes",
    keywords: "notebooks pages folders create move delete depth inbox all notes pinned kind note create page board",
    steps: [
      "Create notebook/section: FolderTree → New notebook / + on a notebook. Rename/delete/move/reorder via menu. Delete leaves notes orphaned at 'None'.",
      "Create page: title input + template picker (Blank / Meeting / Daily) → New page (markdown) or New board (Excalidraw whiteboard, JSON scene).",
      "Move: drag a page/board onto a notebook (or All notes) on desktop; on phone use the Move dropdown per row.",
      "Filter: Search title & content, Pinned toggle, Tags chips (All tags resets), Show archived. Active row highlights; click row or Enter/Space to navigate to /notes/:id.",
      "Pin/Archive/Delete live in the editor toolbar; Page tint color tints the card rail.",
    ],
    notes: [
      "Max depth obeys Settings → Maximum folder nesting depth (same as task folders). Tablet limits drag differently.",
      "Download all pages as .md zip from the Notebooks pane (Collects snapshot via zipStore) or per-page .md from the editor.",
    ],
  },
  {
    id: "notes-markdown-editing",
    title: "Markdown editing and preview",
    summary:
      "Edit on the left, Preview/Split on the right. Toolbar wraps selections; auto-save debounces (800/1200 ms). Print and .md export included.",
    category: "Notes",
    keywords: "markdown editing preview split edit toolbar bold italic heading list checkbox link code wiki math auto save debounce print export",
    steps: [
      "Choose view: Edit / Split / Preview. Phone defaults to Edit; desktop to Split. Preview debounces (120/220 ms); saving debounces longer (800 desktop / 1200 touch).",
      "Toolbar: H1–3, B, I, bullet/numbered list, checkbox, link, ` inline code, ``` fence, [[ wiki ]], $ math, $$ display. Click wraps current selection via applyMdSnippet.",
      "Save status shows Editing… / Saving… / Saved / error badge. Saves flush on tab hidden and unmount.",
      "Blocks of math ($…$ inline, $$…$$ or \\[…\\] display) render via KaTeX — '$10 and $20' is not treated as math.",
      "Buttons: .md downloads a Markdown file, Print forces preview then window.print. Tint/Notebook/Project pickers set folder/project/color.",
    ],
    notes: [
      "Embedded Excalidraw inline blocks use ```excalidraw fences; editing one mounts a small ExcalidrawPad (Done exits).",
      "Large scenes serialize as JSON; avoid hand-editing the JSON block outside the editor.",
    ],
  },
  {
    id: "notes-templates",
    title: "Page templates",
    summary: "Blank, Meeting, Daily — set content on create. Further typing is normal Markdown.",
    category: "Notes",
    keywords: "templates blank meeting daily agenda attendees notes action items priorities date page template",
    steps: [
      "Before New page, pick template via the pill row: Blank (empty), Meeting (Agenda/Attendees/Notes/Action items), Daily (Today's date header + Priorities).",
      "Type a title first or pick a title prefilling ('Meeting notes', dated 'Daily note', etc.). Content is templateContent(templateId).",
      "Boards ignore templates — they start from an empty Excalidraw scene.",
    ],
  },
  {
    id: "notes-slash-menu",
    title: "Slash menu — local snippets vs Knowledge",
    summary:
      "Type / in the editor. Local snippets (/h1, /todo…) expand on Enter/Tab/Space. Otherwise a Knowledge slash menu offers /define, /link, /see, /map, /card when those modules are on.",
    category: "Notes",
    keywords: "slash menu local snippets h1 h2 h3 todo meeting math eq define link see map card knowledge flashcards",
    steps: [
      "In the textarea, type /. Local snippets: h1 (# Heading), h2 (## Heading), h3, todo (- [ ]), meeting (full Agenda template), math ($x$), eq (display $$). Type the exact word (e.g. /h1) then press Enter, Tab, or Space to expand immediately without the popup.",
      "If the word isn't a local snippet (or just '/' prefix), and Knowledge Graph or Flashcards is enabled, a slash popup opens. Choose: Define a term (creates wiki plus page), Link [[Title]], See also (relate notes), Map (jump to Knowledge), Card (create flashcard from selection).",
      "For /define and /link, suggestions are fetched via api.knowledge.suggest debounced 120 ms (filtered by typed query). Esc cancels.",
    ],
    notes: [
      "When slashEnabled is false (neither knowledge nor flashcards enabled), only local snippets work.",
      "Running Make Card without a selection opens the flashcard dialog with empty front; you can also select text then /card to prefill.",
    ],
  },
  {
    id: "notes-tex-math",
    title: "TeX / KaTeX math",
    summary:
      "Inline $…$ and display $$…$$ or \\[…\\] render via KaTeX. Dollars next to digits are not math.",
    category: "Notes",
    keywords: "tex katex math inline display $$ heavy inline dollar money price not math rendering markdown",
    steps: [
      "Inline: surround TeX with $…$ — e.g. $x$ or $E=mc^2$. There must be no whitespace immediately after the opening $.",
      "Display: use a single line $$…$$ or multi-line $$ on its own line, or \\[ … \\].",
      "Hover/math blocks use the katex output with md-math classes; $$ block math centers in a md-math-block div.",
    ],
    notes: [
      "Example: The price is $10 and $20 renders as dollars, not math, due to dollar-digit adjacency and whitespace rules in splitInlineMath.",
      "Errors in TeX are shown as raw in katex with throwOnError:false.",
    ],
  },
  {
    id: "learn-workspace",
    title: "Learn: textbook PDF beside a canvas",
    summary:
      "Work through problems with the book's PDF on one side and a canvas page on the other, organized Topic → Book → Part → Chapter → Problem → Sub problem.",
    category: "Learn",
    keywords: "learn study textbook pdf problem chapter book topic canvas clip exercise homework progress status page",
    steps: [
      "+ Topic in the library, then ⋯ → Add book / part / chapter / problem. Level names are defaults — ⋯ → Rename level to call a level anything (e.g. Section).",
      "⋯ → Attach PDF on a book. Everything inside that book opens the PDF; your reading position is remembered.",
      "Problems you add while reading are pinned to the current page and start as To do. ⋯ → Pin to page re-pins; opening a problem jumps the PDF there.",
      "New canvas on a problem opens a full canvas page beside the PDF (status becomes In progress). ✂ Clip on the PDF toolbar: drag a box to copy the question onto the canvas.",
      "Mark problems Done / Stuck from ⋯; chapters and books show done/total progress. Drag the divider to resize, ◨ hides the PDF.",
    ],
    notes: [
      "Signed-in accounts store PDFs on the server (up to 300 MB; Cloudflare caps a single upload near 100 MB). Local mode keeps PDFs in this browser only.",
      "Learn canvases are separate from Notes and don't appear in the Notes list.",
    ],
  },
  {
    id: "notes-canvas-pages",
    title: "Canvas pages (OneNote-style)",
    summary:
      "Freeform notebook pages: click anywhere to type, ink and shapes, note tags, tables, pictures, files, audio/video recordings, equations, Excalidraw drawings, page versions and password protection.",
    category: "Notes",
    keywords:
      "canvas onenote freeform page ink pen highlighter tags todo table picture attachment audio video recording equation excalidraw subpage template rule lines password lock versions find",
    steps: [
      "New canvas creates a canvas page in the current notebook. Click anywhere on the page to start a text box; drag its top bar to move it, drag its right edge to resize.",
      "Home: fonts, sizes, colors, highlight, styles, lists, alignment, format painter, note tags (Ctrl+1 To Do … Ctrl+9), Find tags, and ✓→ Task to turn a line into a Planner task.",
      "Insert: tables (Tab moves between cells), files, pictures, camera, links (Ctrl+K), links to other pages, audio/video recording, date/time stamps (Alt+Shift+D/T/F), equations, symbols, Excalidraw drawings, templates. Paste or drag files straight onto the page.",
      "Draw: pen, highlighter, line/arrow/rectangle/ellipse, eraser, and lasso Select to move or delete ink and boxes. A stylus disables finger inking (palm rejection).",
      "View: zoom (Ctrl+wheel), page width, page color, rule lines and grid, full page view, read aloud. Review: spelling, Find on page (Ctrl+F), tag summary, word count.",
      "History: page versions (kept on this device), password protection (encrypted in the browser — no recovery), export to HTML/JSON, print.",
      "Page order: ↑/↓ moves a page, ⇥/⇤ makes it a subpage or promotes it, + Sub adds a subpage.",
    ],
    notes: [
      "Locked pages are left out of search, tag summaries and versions, because the server only stores the encrypted envelope.",
      "Images are downscaled to 1800px; attachments are capped at 12 MB each.",
    ],
  },
  {
    id: "notes-excalidraw-boards",
    title: "Excalidraw boards",
    summary:
      "Whiteboards stored as JSON scene per note/embedded fence. Fullscreen and Print friendly; lazy-loaded pad.",
    category: "Notes",
    keywords: "excalidraw boards whiteboard drawing scene fullscreen json embedded fence lazy import",
    steps: [
      "New board: title → New board. The scene serializes to JSON stored as note content (contentFormat: excalidraw).",
      "Edit: board shows directly via ExcalidrawPad (lazy); onSceneChange auto-serializes and schedules save.",
      "Inline boards: click ✏️ Drawing in the Markdown toolbar (or type /draw), or inside Markdown write ```excalidraw \\n <scene JSON> \\n```; preview renders a locked pad with a Click to edit overlay; Done exits. Multi inline blocks are supported via embedded index.",
      "Use Fullscreen (board header) to expand to viewport; Esc exits. Print from Split/Preview. Hover prefetches the pad chunk.",
    ],
    notes: [
      "Fullscreen tuning in Settings → Notes · Fullscreen moves the Exit chip (bottom is default to avoid clashing with Excalidraw top tools).",
      "Very large JSON scenes may slow auto-save; the debounce is longer on touch.",
    ],
  },
  {
    id: "notes-wiki-links",
    title: "Wiki links, backlinks, and linked tasks",
    summary:
      "[[Title]] creates wiki links. Outgoing and backlinks panels show connections; link tasks inline via the task select.",
    category: "Notes",
    keywords: "wiki links backlinks outgoing linked tasks [[ ]] note linking graph connections relate",
    steps: [
      "Write [[My Idea]]. The render shows a wiki-link span; listWikiLinks extracts targets for the detail pane.",
      "In the editor's Wiki/links pane: Outgoing (parsed from content), Backlinks (notes linking to this one), and Linked tasks (tasks attached via linking API).",
      "Attach a task via the Link task select (filters to open non-archived tasks); remove via × on the linked task chip.",
      "When Knowledge Graph is on, [[links]] feed graph edges — missing targets show as unresolved with a Define button on the Knowledge page.",
    ],
    notes: [
      "Wiki links are title-based. Renaming a target note does not auto-rename existing [[text]] in other notes.",
      "Tags, backlinks, and tasks refresh with the note detail query (via useNoteQuery + api.notes.list with archived=all for titles).",
    ],
  },
  {
    id: "notes-tags-pins",
    title: "Tags, pins, and archiving pages",
    summary:
      "Tag notes, pin favorites, archive old pages, filter by tag/pinned/archived in the middle list.",
    category: "Notes",
    keywords: "tags tagId pinned pin archive filter normal filtered all tags create remove chip",
    steps: [
      "In the editor's Tags pane: chips of active tags (× removes), dropdown of available tags → attach, or type new name → Create & attach.",
      "Pin/Unpin and Archive/Unarchive via buttons in the toolbar; archived rows show only when Show archived pages is on.",
      "In the middle pane, Pinned button toggles pinnedOnly, Tags chips set tagId filter, and Show archived toggle reveals archived pages. Any filter shows only that slice; 'Empty notebook' empty-state updates accordingly.",
    ],
    notes: [
      "Tags are global to the user, not per-notebook. Colors are optional per tag.",
      "Pinned drives a special 'No pinned pages' empty-state hint.",
    ],
  },
  {
    id: "knowledge-graph",
    title: "Knowledge Graph",
    summary:
      "Optional module: friendly concept map from [[wiki links]] and /define. Focus vs Map modes with search, blurb, and unresolved Define.",
    category: "Notes",
    keywords: "knowledge graph define link see map concept blurb edges nodes unresolved circular search focus",
    steps: [
      "Enable Settings → Modules → Knowledge Graph (requires Notes). Type /define in any note to add a term + page (via slash menu: api.knowledge.define).",
      "Open /knowledge: header shows resolved/unresolved/notes counts; pill toggle Focus vs Map.",
      "Focus mode: needs selected node (via ?focus=noteId). Shows title, Open note, blurb preview, Links out (with Missing tags) and Linked from backlinks. Missing unknown targets expose Define.",
      "Map mode: SVG radial layout (≤ 40 nodes, radius 40 + n*8 capped 160) with lines for resolved edges; click a node to focus.",
      "Left rail: search filters by title/blurb; up to 12 unresolved entries with source title + Define.",
    ],
    notes: [
      "Commands that appear only with knowledge on: /define, /link, /see, /map. Without them, slash falls back to local snippets only.",
      "Example empty-state: 'Use /define in a page…' pointing to the slash trigger.",
    ],
  },
  // ── Flashcards ───────────────────────────────────────────────────
  {
    id: "flashcards-overview",
    title: "Flashcards — overview",
    summary:
      "Optional spaced-repetition. Decks per language, cards (basic/cloze) with SM-2 scheduling, review queue, manual suspend.",
    category: "Notes",
    keywords: "flashcards overview decks cards spaced repetition SM2 review queue language deckId",
    steps: [
      "Enable Settings → Modules → Flashcards (works standalone or with Notes).",
      "Decks tab: new deck name + language (en/es/fr/de/it/pt/zh/ja/ko/ar/he/hi/ru) → Add. Each deck shows dueCount/cardCount/language, actions Review (filters + switches tab) and Delete (clears filter if active).",
      "Cards tab: filtered list (by ?deck= if filtered) showing front/back, due date, ease, with Delete per row. Create via MakeFlashcardDialog header button or /card slash in Notes.",
    ],
    notes: [
      "Languages cover major scripts: jp/kr/cn/he/ar/ru/hi auto-detected if not chosen; manual picker always wins.",
      "Dues come from api.flashcards.stats showing due/total/decks for headers and the Flashcards nav badge (if enabled).",
    ],
  },
  {
    id: "flashcards-review",
    title: "Flashcards — review queue",
    summary:
      "Review tab shows due + total + deck counts, progress, flip, speak, and four grades. Queue max 50 due.",
    category: "Notes",
    keywords: "flashcards review due queue flip speak grades again hard good easy SM2 grade",
    steps: [
      "Open Flashcards → Review. Header shows due/total/decks. Progress line says 'reviewed done · remaining left'.",
      "Card shows deck tag, front; click Show or press Space/Enter to flip and reveal back.",
      "Grade with buttons (or keys 1–4 when flipped and not typing): Again, Hard, Good, Easy. Call is api.flashcards.review({grade}); queue advances or refreshes when finished.",
      "Use SpeakButton to hear front/back (effectiveLanguage + ttsRate/ttsLang from Settings → General · Platforms).",
      "Tip line reminds that /card in Notes creates a flashcard from notes.",
    ],
    notes: [
      "Keyboard while review: flips Space/Enter; grading 1-2-3-4 mapping → again/hard/good/easy. Inputs unfocus grading.",
      "Badge on Flashcards tab (if Show due-count badge on Flashcards enabled) polls stats every 60 seconds and shows 99+/9+ caps.",
    ],
  },
  {
    id: "flashcards-cloze-tts",
    title: "Flashcards — cloze, suspend, and TTS",
    summary:
      "Cloze uses {{c1::answer}} / {{c1::answer::hint}} and renders as […]; TTS reads cards in the card's language or auto-detected script.",
    category: "Notes",
    keywords: "flashcards cloze c1 c2 suspend language tts speak pronunciation text to speech auto detect",
    steps: [
      "Basic card: front/back text fields (max 8000). Cloze: write 'The capital is {{c1::Paris}}' — prompt renders 'The capital is […]' and back lists collected answers.",
      "Cards may carry language (nullable); if null, detectFlashcardLanguage guesses from leading characters (히 한 한 ه  / משה). Manual language overrides detection.",
      "TTS: SpeakButton tries browser Web Speech in that language at rate uiPrefs.ttsRate/lang; optional server GOOGLE_TTS_API_KEY provides Cloud TTS fallback.",
      "Suspend a card via update (suspended:true) to hide from due; unsuspend to requeue. Edit deck/card inline via modals sending updateFlashcardDeck/Input.",
    ],
  },
  // ── Optional modules: Board views ────────────────────────────────
  {
    id: "kanban-board",
    title: "Kanban board",
    summary:
      "Board columns mapped to TaskStatus (To do / In progress / Waiting / Done). Edit columns, enforce WIP limits, drag cards, filter by project/folder, swimlanes by project.",
    category: "Work & Time",
    keywords: "kanban board columns WIP limit warn block drag drop swimlanes project folder status",
    steps: [
      "Enable Settings → Modules → Kanban (Tasks provides the data). Columns default to 4 mapped to status enum, with wipLimit nullable and sortOrder.",
      "Double-click a column header to rename (Enter saves, Esc cancels); set WIP limit number next to header; reorder with ←/→ (persists via updateSettings({kanbanPrefs:{columns}})).",
      "Drag cards (desktop draggable text/task-id) to a column or between cards; drop inserts at index. On phone use a per-card Status dropdown.",
      "Filters: Project dropdown, Folder dropdown, Swimlanes by project toggle (desktop only groups lanes by projectId). Disabled filters still show all flows.",
      "WIP mode per session: Off (ignore), Warn (toast when over), Block (refuse). Click the selected card to open the detail drawer: title (live), status/priority/due/estimate/description; detail save calls tasks.update with sortOrder rebalance.",
      "Tabs on phone show status counts; detail drawer anchors there.",
    ],
    notes: [
      "Completed/cancelled/archived excluded; refresh reloads columns. WIP only warns/blocks on entry — not retroactively.",
      "Columns are persisted to UserSettings kanbanPrefs; wipMode stays local state.",
    ],
  },
  {
    id: "gantt-timeline",
    title: "Gantt / Timeline",
    summary:
      "Long-range project schedules per project. Bars from earliestStart/dueAt, drag-move or resize, zoom, and task dependencies (predecessor → successor) drawn as SVG bezier lines.",
    category: "Work & Time",
    keywords: "gantt timeline bars dependencies predecessor successor drag resize zoom project earliestStart dueAt",
    steps: [
      "Enable Settings → Modules → Gantt. Pick an active project (defaults to first non-archived).",
      "Task window: earliestStart else (dueAt − estimatedMinutes); dueAt else (start + estimate) — min 1-day span. Hidden tasks without dates show empty state.",
      "Zoom pills: Day (−3 to +14 days padding) / Week (−7 to +28) / Month (−14 to +60); ticks every tickStepDays (1/7/14). Today line overlays when inside range.",
      "Drag: hold bar to move or right handle to resize; optimistic setTasks with datesFromDrag, on pointerup calls tasks.update({earliestStart,dueAt}) with rollback on failure. Click bar/label to select & show detail panel.",
      "Dependencies: detail panel lists predecessors with Remove; Add select excludes self + existing, calls api.dependencies.create. Lines are SVG bezier pct coords between bars.",
      "Bars: leftPct/widthPct relative to spanMs (min width 1.2%) with row height 40 + 168 label gutter.",
    ],
    notes: [
      "Non-cancelled/archived tasks only. Zoom defaults Day.",
      "Dependencies never cycle-check in this UI — avoid circular links.",
    ],
  },
  // ── Work & Analytics ─────────────────────────────────────────────
  {
    id: "work-mode",
    title: "Work Mode — track real time",
    summary:
      "Start, pause, and stop real work time from Work (left nav → Work). Paused time does not count. Closed intervals become Work calendar blocks and a payroll timesheet.",
    category: "Work & Time",
    keywords:
      "work timer timesheet payroll hours start pause stop goal daily weekly copy csv log actual intervals work module left nav",
    steps: [
      "Open Work from the left nav and click Start Work. The timer starts immediately (optionally pick a task or Other / No task).",
      "Pause when you step away; Resume when you return; Stop when the session is done. Each active interval appears on the Work calendar (name Work color #3D5A80).",
      "Open /work for Today/This Week vs your goals (default 4h/20h), plus Remaining. Use Copy Timesheet, Copy Daily Totals, or Export CSV.",
      "Goals header edits daily/weekly hours (0+, 0.25 step), pay period days 1–31, and anchor. Goals never fabricate time — only Start/Resume/manual log edits count.",
      "Time log shows intervals per local day; per-interval Edit (datetime-local + note), History (edit audit), Delete. Add interval panel creates a manual slice (start/end + task + note).",
    ],
    notes: [
      "Work is a separate system from legacy per-task timers; both can run but are independent.",
      "Timesheet views: Day / Week / Pay period (14 days default, mondayAnchorFor) / Custom — prev/next shifts by view length. Custom uses two date pickers.",
      "Format helpers: formatHms HH:MM:SS, formatHoursColon H:MM, formatDurationWords 1h 30m / 45s, decimal hours, CSV date,start,end,duration,task (24h HH:mm). Range total + daily totals included.",
    ],
  },
  {
    id: "analytics-metrics",
    title: "Analytics",
    summary:
      "Optional metrics for a date range: tasks open/completed, completion rate, streak, planned vs actual minutes, active projects/goals, and per-day charts. Exportable as CSV.",
    category: "Work & Time",
    keywords: "analytics metrics summary completions planned actual byStatus byDay range week last 7 30 custom export csv",
    steps: [
      "Enable Settings → Modules → Analytics. Open /analytics → pick This week (Mon-Sun), Last 7, Last 30, or Custom (two dates).",
      "Header cards: Open tasks | Completed in range | Completion rate % | Streak days | Planned minutes | Tracked minutes | Active projects | Active goals.",
      "Charts: completionsByDay bars (height vs max count) with short date labels; plannedVsActualByDay dual bars (planned vs actual minutes, scaled to maxMinutes) with legend; By status entity list with counts.",
      "Export CSV → analytics-YYYY-MM-DD.csv with rows metric,value then date,completions,planned,actual via download blob.",
    ],
  },
  {
    id: "time-tracking-legacy",
    title: "Time Tracking (per-task)",
    summary:
      "Optional legacy: start/stop per task + time entries + report. Use Work Mode for payroll; this tracks estimate vs actual per task.",
    category: "Work & Time",
    keywords: "time tracking legacy per task entries report running open grouped day week project history edit",
    steps: [
      "Enable Settings → Modules → Time Tracking. Open /time to see Running banner (elapsed+actual/estimated), Open tasks (40), Report (grouped by day/week/project with minutes), and History (last 50 with inline minutes/note edit, delete).",
      "Start/Stop per row; polls every 30 seconds (api.time.running). Report rows show minutes with total at bottom.",
    ],
    notes: ["Work Mode is always on regardless of this toggle — this module is additive."],
  },
  // ── Reminders & Notifications ────────────────────────────────────
  {
    id: "reminders-standalone",
    title: "Reminders",
    summary:
      "Standalone alerts at a specific fireAt — not tied to completing a task. Filed in task folders, shared taxonomy with Tasks.",
    category: "Reminders & Notifications",
    keywords: "reminders standalone alert fireAt title folder snooze minutesBefore due task block event",
    steps: [
      "Enable Settings → Modules → Reminders. Open /reminders.",
      "Create: title + datetime-local (default +30 min) → creates in the currently selected folder (uses same task-folder kind).",
      "List: only current/future standalone reminders, optionally filtered by selected folder and Include tasks from subfolders.",
      "Per row: title, when (locale with hour12), folder label if Show path on, actions Edit (title/when/folder) / Snooze 10 min (preset 10m via api.reminders.snooze) / Delete. Folders pane mirrors Tasks folders (create/rename/delete/move/reorder, drag on desktop).",
      "On phone: folder drawer collapse toggles the list; on desktop both panes visible.",
    ],
    notes: [
      "Task-attached reminders (per-due multiple reminders) are not shown here — they live on the task's Edit modal and on Planner/Calendar's reminder strip.",
      "Reminders fire via in-process scheduler → pending_notifications; web polls Notification Web API. Test: Settings → Notifications → Test reminder (10s) — close the PWA, expect a system notification if push is subscribed.",
    ],
  },
  {
    id: "notifications-push",
    title: "Notifications and closed-app push",
    summary:
      "Polling alerts plus optional background push (Chrome + iOS Home Screen). Enable once per device and test with the PWA closed.",
    category: "Reminders & Notifications",
    keywords: "notifications push web push service worker iOS home screen enable test reminder background closed app permission",
    steps: [
      "Settings → General · Notifications shows status: Not enabled yet / Enabled — alerts while open / Enabled — background push registered / Blocked (needs browser/site permission).",
      "iPhone/iPad: first Add to Home Screen, open from the icon, then tap Enable notifications. Chrome desktop/Android can prompt directly.",
      "Tap Enable notifications → if granted, enables Web Push subscription (pushStatus prompt → subscribed). Retry background push if 'alerts while open' but not subscribed.",
      "Test: with permission granted, use Test reminder (10s) to create a standalone reminder firing in ~10s. Close the PWA completely — you should get a system notification even with the app closed (if subscribed). Dismiss or Open from the toast navigates to target href.",
      "If denied, open browser/OS site settings for this origin → Notifications Allow → reload.",
      "Banner: IosInstallBanner and ClosedAppPushBanner help users on unsupported display modes.",
    ],
    notes: [
      "Application note appears under Settings → Calendar sync reminds that polling is cheap — it runs even when push isn't registered.",
      "Push requires both Notification permission and webPushSupported; iOS unsupported until 16.4 with Home Screen.",
      "Daily and per-interval reminder types share the same delivery (reminderIsCurrentOrFuture cutoff).",
    ],
  },
  // ── Collaboration & AI ───────────────────────────────────────────
  {
    id: "collaboration-sharing",
    title: "Collaboration — share and assign",
    summary:
      "Share projects with a token invite; members get read, owner can regenerate/revoke; assign tasks to users.",
    category: "Collaboration & AI",
    keywords: "collaboration share project token invite owner member assignee assign join revoke collaborate",
    steps: [
      "Enable Settings → Modules → Collaboration. Open /collaboration — loads projects + users via api.",
      "Lists: Owned vs Member. Click to select. Dropdown groups by optgroup. If isOwner, Generate/Refresh shareToken + display code + join URL (origin+joinPath with Copy), and Revoke.",
      "Join: paste a shareToken → Join via api.collaboration.join (messages 'Already a member' vs 'Joined'); auto-selects project.",
      "Members list shows role owner/member + email. Next, Assign per-task: dropdown of tasks (≤50) picks assignee to api.collaboration.setAssignee; list shows assigneeName via users.find. When no members, falls back to all users.",
    ],
    notes: [
      "Only shareToken-based invites exist — no email invites, no SaaS roles. Calendar agentPermission (none/read/write) is per-calendar for MCP but not surfaced here.",
      "Cloud only (requires getUserId and api auth). Local mode shows empty.",
    ],
  },
  {
    id: "ai-scheduling",
    title: "AI Scheduling (heuristic)",
    summary:
      "Optional heuristic packer (not LLM) that suggests unscheduled open tasks in free work-hour slots, then applies them as PlanningBlocks in bulk.",
    category: "Collaboration & AI",
    keywords: "AI scheduling heuristic packer suggestions workday hours days ahead default estimate unscheduled apply undo",
    steps: [
      "Enable Settings → Modules → AI Scheduling. Open /ai-scheduling.",
      "Preferences (live draft, Save validates end>start): Workday start 0–23, end 1–24, daysAhead 1–21, defaultEstimateMinutes 15–480 step 15, timelineScrollHour 0–23. Save persists to settings.schedulingPrefs (api.settings.update), reloads suggestions. Defaults 9–18, 7 days, 60m.",
      "Suggestions: api.aiScheduling.suggestions({days,limit:12}) → shows estimatedMinutes/start/end/reason; all pre-checked. Message: 'No unscheduled…' or count.",
      "Apply: chosen tasks → api.aiScheduling.apply([{taskId,startTime,endTime}]) creates blocks; stores lastAppliedBlockIds for undo; scheduled count shown. Undo deletes those ids via api.aiScheduling.undo. Refresh reloads.",
    ],
    notes: [
      "Apply disabled if zero selected or loading; Undo disabled if no prior batch in this session.",
      "After apply, tasks disappear from unscheduled and appear on the Planner/Calendar grids immediately.",
    ],
  },
  {
    id: "aac-words",
    title: "Words / AAC builder",
    summary:
      "Tap or type with predicted next words, multilingual (en/he/es). Build a sentence, tap tokens to remove, speak via TTS, copy to clipboard.",
    category: "Collaboration & AI",
    keywords: "aac words builder sentence suggestions predictive next word chips language locale hebrew spanish speak tts",
    steps: [
      "Enable Settings → Modules → Words / AAC. Open /aac.",
      "Pick Locale via dropdown (en/he/es) — choice stored in localStorage dms_aac_locale; pack sets dir and speakLanguage (resets tokens).",
      "Row: tokens appear as tap-to-remove chips; draft input at the end shows placeholder (Start with a word… / localized). Suggestions: predictNext(tokens,{limit:28,prefix:draft,locale}) ranked by p, topP as reference, opacity + bar + pct badge.",
      "Type: Enter commits whole draft tokenized (tokenizeSentence); Space commits typed word; Backspace on empty draft removes last token. Buttons: Backspace (truncate draft or last token), Clear (all), Speak (sentence||draft via SpeakButton with pack.speakLanguage).",
      "Click any chip to addWord(word); No matches shows 'No matches — press Enter to add what you typed.' localized.",
    ],
    notes: [
      "No server or project data involved; aacLexicon + aacPredict run client-side with small bigram/trigram packs.",
      "Speak uses the same ttsRate/ttsLang from uiPrefs as flashcards — system's Web Speech list varies by browser/OS.",
    ],
  },
  // ── Settings ─────────────────────────────────────────────────────
  {
    id: "settings-overview",
    title: "Settings — overview",
    summary:
      "Single page for account, theme, navigation, modules, work, flashcard badge, platforms, notifications, calendar/planner, tasks, folder, colors, life areas, Google, backup, and trash.",
    category: "Modules & Settings",
    keywords: "settings overview account theme modules work flashcard platforms notifications calendar planner tasks folders colors backup",
    steps: [
      "Open /settings. Sections are collapsable and linkable via /settings#id (anchor flashes on jump).",
      "Each collapsable header hides its body for scanning; Opening via hash automatically expands it.",
      "Changes mostly save immediately (toggles) or with Save (hours/depth/palette). Refresh checks api.googleStatus for the Google card.",
    ],
  },
  {
    id: "settings-modules-toggle",
    title: "Modules — turn surfaces on or off",
    summary:
      "Tasks, Calendar, Planner, and Work are always on. Projects + Notes are toggleable core (default on). Others are optional (default off) and lazy-load only when enabled.",
    category: "Modules & Settings",
    keywords: "modules toggle optional core projects notes kanban gantt time goals areas multiple reminders analytics collaboration ai scheduling knowledge graph flashcards aac enable disable lazy nav",
    steps: [
      "Open Settings → Modules. Core toggleables: Projects, Notes. Optionals (all default off): Kanban, Gantt, Time, Goals, Life areas, Multiple task reminders, Reminders, Analytics, Collaboration, AI Scheduling, Knowledge Graph, Flashcards, Words/AAC.",
      "Toggle: updateSettings({enabledModules:{id:enabled}}) via api.settings.update. Disabled modules vanish from nav and are not fetched/lazy-loaded.",
      "Knowledge Graph requires Notes; Words/AAC and Flashcards work standalone.",
      "Open section shows quick links to enabled module surfaces (e.g. /kanban when Kanban on).",
    ],
    notes: [
      "Modules are saved per-user (parseEnabledModules with DEFAULT_ENABLED_MODULES fallback).",
      "512.x stylesheets for disabled modules are never fetched, keeping bundle small.",
    ],
  },
  {
    id: "settings-appearance",
    title: "Appearance — theme, time, and palette",
    summary:
      "Theme (System/Light/Dark), 12h/24h clock, and one custom RGB palette preset per account. Saved locally and to the account.",
    category: "Modules & Settings",
    keywords: "appearance theme system light dark time format 12h 24h palette custom rgb preset accent background text panel sidebar color",
    steps: [
      "Settings → General · Theme: pick System (follows OS), Light (cool slate + teal), or Dark (true black + planner blue). Fieldset synchronizes with prefs.theme and setThemePreference.",
      "Time format radio: 12-hour (AM/PM e.g. 2:30 PM) or 24-hour (00:00–23:59). Affects Calendar and Planner gutter ticks and work clock labels via useTimeFormat.",
      "Custom palette (Optional): ColorPaletteEditor picks RGB per channel (0–255) for accent, background, text, panel, sidebar. Save stores settings.colorPalette; applyColorPalette live-previews and restores on leave if unsaved. Clear removes it.",
    ],
    notes: [
      "Theme stored both in server uiPrefs.theme (sync) and local getThemePreference (immediate). Changing theme updates document state live.",
      "Notes · Fullscreen's Exit chip position (bottom default, left/right/top-*) lives under Settings → Notes · Fullscreen to stay clear of Excalidraw top tools.",
    ],
  },
  {
    id: "settings-calendar-planner-prefs",
    title: "Calendar & Planner preferences",
    summary:
      "Hour lines always show; optional minor lines per hour, timeline start hour, whether to show synced calendar pills and time inside blocks.",
    category: "Modules & Settings",
    keywords: "calendar planner prefs timeline scroll hour minor lines per hour 12h 24h show calendar sources show block time",
    steps: [
      "Lines between hours select: Off (0) or 2/4/6/12 lighter lines per hour (hint e.g. 'Every 30 min'). Saved as calendarMinorPerHour, drives both grids' minor lines and snap.",
      "Timeline starts at: number 0–23 with :00 suffix + Save. Controls initial scroll position for Calendar and Planner day grids (default 8:00).",
      "Toggles: Show synced calendars on Calendar page (pill strip at top, default off), Show time on scheduled blocks (prints start–end inside blocks, hover always shows). Save to uiPrefs.",
      "Show project/folder path on tasks and blocks toggle (off) is technically under task folders but affects blocks too — shows 'Project · Folder / Subfolder' line under titles.",
    ],
  },
  {
    id: "settings-tasks-prefs",
    title: "Tasks preferences",
    summary:
      "Quick Add, default estimate, folder depth and subfolders, search includes, plus entity colors and badge toggles.",
    category: "Modules & Settings",
    keywords:
      "tasks prefs quick add default estimate minutes folder depth max depth include descendants location path search include completed deleted",
    steps: [
      "Show Quick Add: on/off the floating +, Quick Add with T/R buttons in the left menu, and the T (task) / R (reminder) shortcuts (N also works for tasks). The modal has Task and Reminder tabs. Saved uiPrefs.showQuickAddFab.",
      "Default estimate (minutes) number with Save (1–1440, default 60) — seeds quick-add task budget. Also schedulingPrefs.defaultEstimateMinutes for AI heuristic.",
      "Task folders card: Maximum folder nesting depth (1–20, default 7) Save → maxFolderDepth; Include tasks from subfolders toggle (off lists only that folder); Show project/folder path toggle; Entity task colors per folder/project (picker not in this section but related).",
      "Search: Include completed tasks in search / Include deleted tasks in search checkboxes (both off by default, saved as uiPrefs searchInclude*).",
    ],
    notes: [
      "Search toggles affect both / search overlay and api.tasks.list search semantics (delegated to server/local router).",
      "Flashcards nav badge toggle lives in its own section when the Flashcards module is on (Settings → Flashcards).",
    ],
  },
  {
    id: "settings-entity-colors",
    title: "Folder and project colors",
    summary:
      "Assign one accent color per folder and per project. Persisted per user and shown as a left-border or chip on tasks and blocks.",
    category: "Modules & Settings",
    keywords: "entity colors folder project accent color task block chip border settings",
    steps: [
      "Open Settings → Tasks · Folders → the EntityTaskColorsSettings section (folder/project color palettes).",
      "Pick a swatch per folder or per project; the choice writes to uiPrefs.entityTaskColors.folders/projects record maps.",
      "Tasks and blocks render the accent via resolveTaskAccentColor (CSS --entity-color) on the card/block shell.",
    ],
  },
  {
    id: "settings-local-backup",
    title: "Local backup — snapshots and zip",
    summary:
      "Write a Markdown snapshot to a chosen folder when the app is open, or download on demand. Also Download all as .md from Notes.",
    category: "Modules & Settings",
    keywords:
      "local backup snapshot directory zip markdown auto interval notes tasks events flashcards choose folder file system access download",
    steps: [
      "Settings → General · Local backup → LocalBackupSettings: pick backupAuto (on while app open), interval hours (1–168, default 24), which kinds (Notes/Tasks/Events/Flashcards), and optionally Choose folder (File System Access API on Chrome/Edge).",
      "Chosen folder writes a snapshot via BackupSnapshot (collectBackupSnapshot → zipStore) to that directory handle; fallback without folder pick uses an in-memory zip download.",
      "Notes also offers Download all as .md zip directly from the Notebooks pane (batch of note.title + content). Per-note .md download lives in the note editor toolbar.",
    ],
    notes: [
      "LocalBackup behaves best standalone — background sync while the app is open only.",
      "On iOS/Firefox fallback, the 'directory' is just a zipped blob downloaded; enableWebPush style option isn't required.",
    ],
  },
  {
    id: "trash-restore",
    title: "Trash — restore or purge",
    summary:
      "Soft-deleted tasks and events sit in Trash. Restore to bring back, or Delete permanently (confirm). Linked from Settings.",
    category: "Tasks",
    keywords: "trash restore purge deleted soft delete permanently delete tasks events",
    steps: [
      "Open /trash (or Settings → General · Trash). Query is api.tasks.list({trash:true}) + api.events.list({trash:true}).",
      "Task row: title, deletedAt, buttons Restore (api.tasks.restore) and Delete permanently (confirm 'Permanently delete \"\"' → purge).",
      "Event row: similar with startTime; same Restore/Purge flow via api.events.*.",
      "To see trashed tasks in global / search, toggle Settings → Tasks → Include deleted tasks in search.",
    ],
    notes: ["Local trash semantics are soft-delete but local-only until sync; cloud Trash is server canonical."],
  },
  // ── Account ──────────────────────────────────────────────────────
  {
    id: "account-sign-in",
    title: "Sign in — Google and email",
    summary:
      "Local is the default. Sign in with Google (OAuth) or email to move to cloud (SQLite on API). MCP and Android companions also need the API up.",
    category: "Account & Sync",
    keywords: "sign in google oauth email password login register cloud account auth callback",
    steps: [
      "On the home/login page, choose Sign in with Google (redirect to /auth/google → WEB_ORIGIN/auth/callback?userId=…) or Email (api.emailLogin / emailRegister).",
      "Google OAuth needs apps/api/.env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI=http://localhost:8787/auth/google/callback (production https://planner.dmsinstitute.org/auth/google/callback), WEB_ORIGIN=http://localhost:5173. Then Sign in with Google; API may show unverified warning for Calendar.",
      "Email register → immediate cloud session via enterCloudSession(userId); local-to-cloud migration is not automatic — Local stays separate.",
      "Seed: npm run db:seed ensures SQLite + API user (cloud/MCP/Android); npm run dev:api on :8787 required for cloud auth, sync, MCP stdio (npm run mcp -w @dms/api).",
    ],
    notes: [
      "API auth attaches X-User-Id; helpers getUserId(), isLocalMode(), isCloudUserId() in api/session + client.",
      "Privacy/Terms are server-hosted Caddy static with React fallbacks at /privacy and /terms (no trailing slash also works).",
    ],
  },
  {
    id: "account-mcp-agents",
    title: "MCP and agents",
    summary:
      "Agents connect via MCP HTTP (/api/mcp/*) or stdio dms-planner. Tool descriptions are imperative — agents must call tools, not just chat.",
    category: "Account & Sync",
    keywords: "mcp agent tool cursor dms-planner stdio http X-User-Id planning blocks create task list",
    steps: [
      "HTTP: GET /api/mcp/tools and /api/mcp/instructions, POST /api/mcp/call with X-User-Id.",
      "Stdio: keep API up (npm run dev:api) then ./scripts/dms-mcp or Cursor 'dms-planner' server from .cursor/mcp.json. Initialize injects instructions; tools say YOU MUST CALL…",
      "Cursor rule .cursor/rules/dms-planner-mcp.mdc (alwaysApply) forces create_task/list_tasks etc.; if ignored, reload MCP, confirm API is up, call get_planner_instructions.",
      "Agent permission is per-calendar (humanPermission/agentPermission none/read/write) checked on every tool via mcp auth.",
    ],
    notes: ["Standalone product — no Franklin coupling except optional sync; agents integrate via REST / MCP only."],
  },
  // ── existing kept (order preserved near Google/account) ─────────
  {
    id: "work-mode-old-alias",
    title: "Work Mode (timesheet alias)",
    summary: "Alias: see 'Work Mode — track real time' above. Use /work for todays vs goals, copy, CSV, and log edits.",
    category: "Work & Time",
    keywords: "work mode alias timesheet log ghost card interval payroll hours copy csv edit history",
    notes: ["This article exists so search for 'timesheet' also lands on the full Work help."],
  },
];

function haystack(article: HelpArticle): string {
  return [
    article.title,
    article.summary,
    article.keywords,
    article.category ?? "",
    article.id,
    ...(article.steps ?? []),
    ...(article.notes ?? []),
  ]
    .join(" ")
    .toLowerCase();
}

/** Match Help articles for the global search overlay. */
export function matchHelpSearch(q: string): SearchResult[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const out: SearchResult[] = [];
  for (const article of HELP_ARTICLES) {
    if (!textMatchesQuery(haystack(article), needle)) continue;
    out.push({
      type: "help",
      id: article.id,
      title: article.title,
      subtitle: article.summary,
      href: `/help#${article.id}`,
    });
  }
  return out;
}

function textMatchesQuery(hay: string, needle: string): boolean {
  if (hay.includes(needle)) return true;
  const words = needle.split(/\s+/).filter((w) => w.length > 0);
  return words.length > 0 && words.every((w) => hay.includes(w));
}
