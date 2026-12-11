# DMS Planner — Ubuntu (Tauri 2)

**Role:** always-on **desktop shell** of the same web UI (`apps/web`). Full product in a native window — not a Notes-first surface. Notes-first lives on the **iPad Safari PWA**. See [`docs/PLATFORMS.md`](../../docs/PLATFORMS.md).

Minimal Tauri 2 wrapper around the Vite web app.

## Requirements

- Node 20+
- [Rust](https://www.rust-lang.org/tools/install) via **rustup** — Tauri 2 needs a current stable toolchain (1.77.2+; prefer latest stable). System packages like `cargo 1.75` are too old for current crates.
- Linux system deps for Tauri (WebKitGTK, etc.) — see [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux)

```bash
# Update Rust if needed
rustup update stable
rustc --version   # should be recent stable

# Debian/Ubuntu example system deps
sudo apt update
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

## Dev

From the repo root (API should also be running on `:8787`):

```bash
npm install
npm run db:seed
npm run dev:api

# In another terminal — builds/opens the native window and starts Vite via beforeDevCommand
npm run dev -w @dms/ubuntu
# equivalent: cd apps/ubuntu && npm run tauri dev
```

Dev loads `http://localhost:5173`. Production build embeds `apps/web/dist`.

## Build

```bash
npm run build -w @dms/ubuntu
```

## Desktop notifications

The shell enables `tauri-plugin-notification` with default capabilities in `src-tauri/capabilities/default.json`.

On first notify, the OS may prompt for permission. Request it from the webview when you wire reminders:

```ts
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";

let granted = await isPermissionGranted();
if (!granted) {
  const permission = await requestPermission();
  granted = permission === "granted";
}
if (granted) {
  sendNotification({ title: "DMS Planner", body: "Reminder due" });
}
```

Without granting permission, notification calls no-op or fail — handle that in the reminder UI.

## Launch on login (stub)

See `desktop-settings.stub.json`:

```json
{ "launchOnLogin": false }
```

When implementing Settings, wire this to [`tauri-plugin-autostart`](https://v2.tauri.app/plugin/autostart/) (`enable` / `disable`). Not hooked up yet.

## Regenerate icons

```bash
cd apps/ubuntu
npm run icon
# uses apps/web/public/icon-512.png via @tauri-apps/cli
```

## Layout

```
apps/ubuntu/
  package.json
  desktop-settings.stub.json
  src-tauri/
    Cargo.toml
    tauri.conf.json   # devUrl :5173, frontendDist ../../web/dist
    capabilities/
    icons/
    src/lib.rs
```
