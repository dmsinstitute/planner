# Setting up DMS Planner: instructions for an AI coding agent

You are setting up a self-hosted copy of DMS Planner for the person you're working with. Follow these steps in order, run the checks, and report what you did. Ask the person before anything marked **ask**.

## What you're installing

A web app (projects, tasks, calendar, planning blocks, notes) with an API server and a SQLite database. It runs on the person's own machine or home server. Data stays on that machine.

Three ways to run it, from simplest:
1. **Docker (recommended):** API, database and web app in two containers.
2. **Node, for development:** API and web app run directly with npm.
3. **Browser-only guest mode:** no server at all; data lives in the browser. Only if the person doesn't want a server.

## 1. Check prerequisites

```bash
docker --version && docker compose version   # for option 1 (Compose v2.24+ needed for optional env files)
node --version                               # for option 2: Node 20 or newer
```

If Docker is missing and the person wants option 1, **ask** before installing it.

## 2. Configure (optional)

Copy the example settings:

```bash
cp apps/api/.env.example apps/api/.env
```

Everything works without editing it: accounts use email and password. Optional settings:
- `OWNER_EMAILS`: the person's email, so their account skips limits on billed features.
- **Google sign-in and Calendar sync:** **ask** whether they want it. If yes, they create an OAuth client (Google Cloud Console → APIs & Services → Credentials → OAuth client ID, type Web) with redirect URI `http://localhost:8080/auth/google/callback` (or their server's address), then put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `apps/api/.env`. Never ask them to paste secrets into chat; have them edit the file themselves.
- Reminders when the app is closed: generate keys with `npx web-push generate-vapid-keys` and set the `VAPID_*` values.

Never commit `apps/api/.env`.

## 3a. Run with Docker

```bash
docker compose -f deploy/docker-compose.local.yml up -d --build
```

Use `PLANNER_PORT=8090` before the command if port 8080 is taken. To reach it from other devices on the home network, they open `http://<machine-ip>:8080` and the `WEB_ORIGIN` and `GOOGLE_REDIRECT_URI` variables must use that address.

## 3b. Run with Node

```bash
npm install
npm run db:seed      # first run only
npm run dev          # API on :8787, web app on :5173
```

## 4. Verify

- Docker: `docker compose -f deploy/docker-compose.local.yml ps` shows both services running, and `curl -s -o /dev/null -w '%{http_code}' http://localhost:8080` prints 200.
- Node: `curl -s http://localhost:8787/health` or open `http://localhost:5173`.
- Open the app, create an account, add a task and a planning block, reload, and confirm they persist.

## 5. Optional: connect AI agents (MCP)

In the app: Settings → Account → Sessions & API tokens → create a token. Then run the stdio server with:

```bash
DMS_API_URL=http://localhost:8080 DMS_API_TOKEN=<token> ./scripts/dms-mcp
```

or point the agent's MCP config at it (see `.cursor/mcp.json` for an example).

## Updating and backups

- Update: pull the latest code, then rerun the Docker command (it rebuilds).
- Back up the database: `docker compose -f deploy/docker-compose.local.yml cp api:/data/planner.db ./planner-backup.db`.

## Don'ts

- Don't expose the server to the public internet without HTTPS and a reverse proxy.
- Don't put secrets in chat, in git, or in files outside `apps/api/.env`.
