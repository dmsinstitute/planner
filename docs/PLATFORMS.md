# Platform strategy

DMS Planner is a **personal** product. Platforms are optimized for how *you* use them, not for maximal feature parity.

## Roles

| Surface | Role | Primary jobs |
|---------|------|----------------|
| **iPad (Safari PWA)** | **Notes studio** | Long-form notes, boards (Excalidraw), folders, knowledge `/define`, reading & writing |
| **Web (desktop browser)** | Full product | Same codebase as iPad; keyboard + wide layouts for Planner/Calendar |
| **Ubuntu (Tauri)** | Always-on desktop shell | Same web UI in a native window; reminders/notifications; optional launch-on-login later |
| **Android (Expo)** | **Companion** | Quick task glance, schedule a block, **quick note capture** — not the rich Notes IDE |

There is **no native iOS app**. iPad *is* the Notes app via **Add to Home Screen** PWA. That is intentional: one Notes codebase (`apps/web`), tablet-tuned CSS/UX.

## Why Notes lives on iPad (web)

- Notes are large (folders, markdown + TeX, Excalidraw, knowledge graph). Duplicating that in Expo would rot.
- iPad Safari PWA is good enough for personal use: fullscreen, home-screen icon, offline shell via service worker.
- Desktop browser / Tauri share the same Notes UI when you need a keyboard.

Android Notes stay **list + quick capture** so phone use stays fast.

## Client detection (`apps/web`)

`lib/platform.ts` sets `data-platform` / `data-form-factor` / `data-display-mode` on `<html>`:

- `ipad` | `iphone` | `android` | `desktop` | `tauri`
- `tablet` | `phone` | `desktop`
- `browser` | `standalone` (PWA) | `tauri`

Tablet Notes use a notes-first chrome (bottom tabs, drawer folders, larger hit targets).

## Home route

| Context | Default after login |
|---------|---------------------|
| iPad / tablet PWA (Notes module on) | `/notes` |
| Otherwise | `/planner` |

## Device registration

API `devices.platform`: `web` | `ios` | `ubuntu` | `android`.

- Web/PWA registers as `web` (iPad PWA included) or we may send `ios` when `isIPad && standalone` for future push routing.
- Tauri → `ubuntu`
- Expo → `android`

## What not to build (yet)

- Native SwiftUI / UIKit iPad app
- Full Notes parity on Android (notebooks, Excalidraw, knowledge map)
- Electron / Windows shell (use Tauri if another OS is needed later)
- Separate “Notes-only” deployable — use the same web app; tablet CSS is the Notes product

## Dev commands

```bash
npm run dev:api
npm run dev:web          # iPad: open host LAN URL in Safari → Share → Add to Home Screen
npm run dev -w @dms/ubuntu
cd apps/android && npx expo start
```
