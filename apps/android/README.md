# DMS Planner — Android companion (Expo)

Phone-oriented **companion**, not the Notes studio.

| Screen | Job |
|--------|-----|
| **Today** | Open tasks + recent notes glance |
| **Capture** | Quick note (title + body) → API |
| **Schedule** | Pick a task + time → planning block |

Rich Notes (folders, Excalidraw, `/define`, knowledge map) live on the **iPad Safari PWA** — see [docs/PLATFORMS.md](../../docs/PLATFORMS.md).

## Requirements

- Node 20+
- Expo Go or Android emulator
- API reachable (`npm run dev:api`)

## Configure API URL

```
# emulator
EXPO_PUBLIC_API_URL=http://10.0.2.2:8787

# physical device — your LAN IP
EXPO_PUBLIC_API_URL=http://192.168.x.x:8787
```

## Dev

```bash
npm install
npm run db:seed
npm run dev:api
cd apps/android && npx expo start
```

## Layout

```
apps/android/
  App.tsx              # companion UI
  src/api/client.ts
  src/offline/queue.ts # stub for later
```
