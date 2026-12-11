import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Stable SW URL so push subscriptions survive deploys. Caddy no-caches /sw.js.
      // External registerSW.js (not inline) so the Content-Security-Policy can forbid inline scripts.
      injectRegister: "script",
      filename: "sw.js",
      includeAssets: [
        "icon.svg",
        "icon-32.png",
        "favicon.ico",
        "apple-touch-icon.png",
      ],
      manifest: {
        name: "DMS Planner",
        short_name: "Planner",
        description: "Tasks, Calendar, and Planner (drag-to-schedule)",
        theme_color: "#111111",
        background_color: "#111111",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        scope: "/",
        icons: [
          {
            src: "icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        // Ship updates immediately so login/OAuth UI is not stuck on old bundles
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        importScripts: ["sw-notify.js"],
        globPatterns: ["**/*.{js,css,html,ico,png,svg,webmanifest}"],
        navigateFallback: "/index.html",
        // Critical: without this, SPA fallback swallows /auth/google and OAuth never starts
        // Denylist API auth routes only — leave /auth/callback for the SPA
        navigateFallbackDenylist: [
          /^\/auth\/(google|local|me|login|register)/,
          /^\/api/,
          /^\/health/,
          /^\/favicon\.ico$/,
          /^\/icon(?:-\d+)?\.(?:png|svg)$/,
          /^\/apple-touch-icon\.png$/,
          /^\/manifest\.webmanifest$/,
        ],
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              /^\/auth\/(google|local|me|login|register)/.test(url.pathname) ||
              url.pathname.startsWith("/api") ||
              url.pathname === "/health",
            handler: "NetworkOnly",
          },
          {
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" &&
              !/^\/auth\/(google|local|me|login|register)/.test(url.pathname) &&
              !url.pathname.startsWith("/api") &&
              url.pathname !== "/health",
            handler: "NetworkFirst",
            options: {
              cacheName: "pages",
              networkTimeoutSeconds: 3,
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8787",
      // Do not proxy /auth/callback — that is the SPA OAuth landing page
      "/auth/google": "http://localhost:8787",
      "/auth/local": "http://localhost:8787",
      "/auth/login": "http://localhost:8787",
      "/auth/register": "http://localhost:8787",
      "/auth/me": "http://localhost:8787",
      "/auth/logout": "http://localhost:8787",
      "/health": "http://localhost:8787",
    },
  },
});
