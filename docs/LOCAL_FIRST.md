# Local-first / free-user cost

**Status (2026-09-06):** **Local** (guest, this device) is IndexedDB. Cloud accounts still use the API + SQLite. Not a rewrite of the signed-in path.

## Two modes

```text
Local (default, no sign-in)
Browser / PWA
    ↓
apps/web/src/api/local/*  (same api.* client)
    ↓
IndexedDB  `dms-planner-local`
    ↓
No account, no API, no per-user server storage
```

```text
Signed in (Google / email)
Browser
    ↓
fetch /api/*  (X-User-Id)
    ↓
Hono + SQLite
    ↓
Optional: Google Calendar, web push, Cloud TTS, MCP, Franklin
```

| Mode | How you get there | Store |
|------|-------------------|--------|
| **Local** | Default. No login. Settings or the sidebar → **Sign in** for cloud. | IndexedDB |
| **Cloud** | `/login` → Google or email | API SQLite |

They are **separate copies**. Signing in does not import Local data. Sign out returns to the Local copy.

Clearing site data wipes IndexedDB. Keep **Settings → Local backup** (zip/folder) free as the escape hatch. Cloud backup/sync/Google/push remain the paid-shaped extras.

## What still needs the API

Google Calendar, web push, Cloud TTS, collaboration sharing, Franklin sync, MCP (Cursor tools talk to the live API).

Ubuntu Tauri and Android companions still use the hosted/local API when signed in. Guest IndexedDB is the web/PWA path.

## Files

- `apps/web/src/api/session.ts` — `local` vs `cloud`
- `apps/web/src/api/local/` — IndexedDB seed + handlers
- `apps/web/src/api/client.ts` — `request()` dispatches to local when `dms_auth_mode=local`
