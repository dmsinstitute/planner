# AGENTS.md — DMS Planner

Five pillars: **Projects · Tasks · Calendar · Planner · Notes**. Work Mode (actual time vs goals, timesheets) is always on. Modular optional features stay off by default.

Notes have three kinds (`contentFormat`): `markdown` pages, `excalidraw` boards, and `canvas` pages (OneNote-style freeform page; JSON doc in `packages/shared/src/canvas.ts`, editor in `apps/web/src/components/canvas/`). Locked canvas pages store an AES-GCM envelope (`canvas-locked`), so the server can't search them. `notes.page_level` (0–2) gives OneNote-style subpages; manual page order uses `sortOrder` steps of 10. Markdown pages embed drawings with the ✏️ Drawing button or `/draw`.

Learn (`/learn`, module `learn`, default on): folders of kind `learn` form the tree (default level names by depth in `packages/shared/src/learn.ts`, overridable via `folders.meta` JSON which also holds `pdfFileId`, `lastPage`, pinned `page`, `status`). Canvases are `canvas` notes filed in learn folders and are filtered out of NotesPage. PDFs: `/api/files` streams to `<db dir>/files/<user>/` (cloud) or IndexedDB `dms-planner-files` (Local); viewer is pdf.js in `apps/web/src/components/learn/PdfViewer.tsx`.

Notes Markdown preview renders TeX (`$x$` inline, `$$…$$` or `\[…\]` display) via KaTeX. `$10 and $20` is not treated as math.

## Commands

- `npm install` — workspace install
- `npm run db:seed` — ensure SQLite + API user (cloud / MCP / Android)
- `npm run dev:api` — API on :8787 (cloud sign-in, MCP, Google)
- `npm run dev:web` — web on :5173; **Local** (guest) needs no API
- `npm run mcp -w @dms/api` — stdio MCP server

## Architecture notes

- Scheduling lives in `PlanningBlock`, not on `Task`.
- Work Mode: `WorkSession` + `WorkInterval` (not `PlanningBlock`). Pause does not count. Closed intervals become Work calendar events.
- Folders organize; Projects are goals; Notes are knowledge (not `Task.description`).
- Modules: user `enabledModules` JSON; nav + lazy routes gated on web.
- Optional Flashcards: decks/cards + SM-2 review; Web Speech TTS (optional `GOOGLE_TTS_API_KEY`).
- Calendar providers: Local + Google (OAuth + Planning sync). Microsoft stubbed.
- Auth: **Local** (default, no sign-in) is IndexedDB on this device (no API). Cloud accounts sign in with `POST /auth/login` / `/auth/register` or `GET /auth/google`; the API sets an HttpOnly `dms_session` cookie (60-day sliding, SHA-256-hashed in `sessions`). Unsafe cookie requests must send `X-DMS-CSRF: 1`. MCP/scripts use personal API tokens (`Authorization: Bearer dms_t_…`, Settings → Account). `X-User-Id` and the implicit dev user only work with `DMS_DEV_AUTH=1` (set by `npm run dev:api`, which then binds 127.0.0.1) — never in production.
- Security invariants: every JSON write passes `middleware/ownership.ts` (referenced ids must belong to the caller or a shared project); outbound fetches to user URLs go through `lib/safe-fetch.ts`; push endpoints are limited to browser push services; The local Caddy configuration sets CSP and browser security headers (no inline scripts — keep it that way).
- Sync: `POST /api/integrations/google/sync` (cloud accounts).
- Reminders: in-process scheduler → `pending_notifications`; web polls Notification API.
- MCP: `/api/mcp/*` + stdio; respect calendar `agentPermission`.
- Cursor MCP: server **`dms-planner`** (`.cursor/mcp.json`, `scripts/dms-mcp`). Initialize injects `instructions`; tools have imperative descriptions. Rule: `.cursor/rules/dms-planner-mcp.mdc` — agents **must** call `create_task` / `list_tasks` / etc., not chat-only.
- If an agent ignores tools: reload MCP, confirm API is up, call `get_planner_instructions`.
- **Data locality:** **Local** (guest / this-device) is IndexedDB in the PWA (no API). Signed-in Google/email accounts still use SQLite on the API. See `docs/LOCAL_FIRST.md`.

Platforms: iPad PWA = Notes-first; Android = companion; Ubuntu Tauri = desktop shell of web. See `docs/PLATFORMS.md`.

Franklin life area is optional integration; core pillars stay independent. See `docs/FRANKLIN.md`.
