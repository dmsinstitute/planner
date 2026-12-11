# DMS Planner

Projects, Tasks, Calendar, Planner, and Notes. Web target: [planner.dmsinstitute.org](https://planner.dmsinstitute.org).

Standalone product — no Franklin coupling. Agents integrate via REST / MCP only.

## Name & product shape

**DMS** is the brand. **Planner** is the product thesis: tasks stay tasks, calendar shows what’s happening, and *planning* is when you put work on the clock (the Planner module / Planning blocks).

We keep the name **Planner** on purpose — not “Manager.” Manager sounds like status and oversight; this app is about allocating time. Later, a first-class AI agent can also be called **Planner**: same word, same job — propose and place blocks on the clock via MCP/API, while the human (or UI) still owns the pillars. Until that agent exists, “Planner” means the human scheduling surface; the framing for the agent is already reserved.

| Layer | Meaning |
|-------|---------|
| **DMS** | Brand / institute product family |
| **DMS Planner** | This app (PWA + API) |
| **Planner** (nav) | Drag-to-schedule / Planning blocks module |
| **Planner** (future agent) | AI that plans — schedules and adjusts blocks through tools |

## Stack

| Layer | Choice |
|-------|--------|
| API | [Hono](https://hono.dev) + Node |
| DB | [Drizzle](https://orm.drizzle.team) + SQLite (Postgres later) |
| Web | React + Vite + TypeScript + PWA + TanStack Query |
| Shared | `@dms/shared` — types, Zod, module registry |
| Ubuntu | Tauri 2 (`apps/ubuntu`) |
| Android | Expo (`apps/android`) |
| MCP | HTTP `/api/mcp` + stdio `npm run mcp -w @dms/api` |

## Monorepo

```
apps/api       REST API, Google sync, reminder scheduler, MCP
apps/web       React client (installable PWA)
apps/ubuntu    Tauri desktop shell
apps/android   Expo APK scaffold
packages/shared
```

## Quick start

Guest / **Local** (this device, no API):

```bash
npm install
npm run dev:web   # :5173
```

The app opens without signing in. Data lives in the browser (IndexedDB).

Cloud (Google / email) and MCP still need the API:

```bash
npm run db:seed
npm run dev:api   # :8787
```

Then **Sign in** from `/login`. Local and cloud are separate copies.

### Keyboard

| Key | Action |
|-----|--------|
| `/` | Search |
| `T` | Quick Add task — `R` for reminder (`N` also works) |
| `C` / `P` | Calendar / Projects ( `T` is Tasks only when Quick Add is off) |
| `Esc` | Close overlay |

### Modules

Settings → Modules toggles Projects, Notes, and optional modules (Kanban, Gantt, Knowledge Graph, Flashcards, …). Disabled modules leave the nav and are lazy-loaded only when enabled.

Flashcards (optional): create Q&A or cloze cards from Notes (`Card` / `/card`), review with spaced repetition, and pronounce via browser Web Speech (optional `GOOGLE_TTS_API_KEY` for Cloud TTS).

## Platforms

| Surface | Role | How |
|---------|------|-----|
| **iPad Safari PWA** | **Notes studio** (primary for notes) | Open web → Share → Add to Home Screen |
| Web (desktop browser) | Full product + keyboard | `npm run dev:web` |
| Ubuntu Tauri | Desktop shell around web | `apps/ubuntu/README.md` |
| Android Expo | Phone companion (today / capture / schedule) | `apps/android/README.md` |

Details: **[docs/PLATFORMS.md](docs/PLATFORMS.md)**.

## Google Calendar

Set in `apps/api/.env` (see `.env.example`):

```
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:8787/auth/google/callback
WEB_ORIGIN=http://localhost:5173
```

Then **Sign in with Google**. Planning blocks sync to a dedicated **Planning** calendar. Trigger sync: `POST /api/integrations/google/sync`.

## MCP (agents / Cursor)

Designed so LLMs **cannot** treat it as optional docs:

| Layer | What |
|-------|------|
| `initialize.instructions` | Mandatory when-to-call rules |
| Tool descriptions | Imperative (“YOU MUST CALL…”) + examples |
| Resource `dms://instructions` | Same rules as a readable resource |
| Prompt `add_task` | Forces a create_task workflow |
| Cursor rule | `.cursor/rules/dms-planner-mcp.mdc` (`alwaysApply`) |

HTTP: `GET /api/mcp/tools`, `GET /api/mcp/instructions`, `POST /api/mcp/call` (`Authorization: Bearer <API token>`; create one in Settings → Account · Sessions & API tokens). Local dev API (`npm run dev:api`, `DMS_DEV_AUTH=1`) still accepts `X-User-Id`.

For the stdio server against production: `DMS_API_URL=https://planner.dmsinstitute.org DMS_API_TOKEN=dms_t_… scripts/dms-mcp`.

Stdio: keep API up, reload MCP server **`dms-planner`**, then say “add a task to …”.

```bash
npm run dev:api
./scripts/dms-mcp   # or Cursor loads it via .cursor/mcp.json
```

## Local Docker setup

Run `docker compose -f deploy/docker-compose.local.yml up -d --build`
and open [localhost:8080](http://localhost:8080). This configuration binds
the web server to the local machine. See [the setup guide](AGENT_SETUP.md)
for local account and database setup.

## Product principle

```
Projects → what am I accomplishing?
Tasks    → what needs doing?
Planner  → when will I do it?
Calendar → what is already happening?
Notes    → knowledge with the work
```

Scheduling lives in `PlanningBlock` — tasks are never converted into ordinary calendar events.
