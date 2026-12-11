import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { migrate } from "./db/client.js";
import { seedIfEmpty } from "./db/seed.js";
import { loadEnvFile, corsOrigins } from "./lib/env.js";
import { authMiddleware } from "./middleware/auth.js";
import { ownershipMiddleware } from "./middleware/ownership.js";
import { aiSchedulingRoute } from "./routes/ai-scheduling.js";
import { analyticsRoute } from "./routes/analytics.js";
import { authRoute } from "./routes/auth.js";
import { calendarsRoute, eventsRoute } from "./routes/calendars.js";
import { collaborationRoute } from "./routes/collaboration.js";
import { dependenciesRoute } from "./routes/dependencies.js";
import { devicesRoute, notificationsRoute, pushRoute } from "./routes/devices.js";
import { integrationsRoute } from "./routes/integrations.js";
import { knowledgeRoute } from "./routes/knowledge.js";
import { flashcardsRoute } from "./routes/flashcards.js";
import { goalsRoute } from "./routes/goals.js";
import { contextsRoute } from "./routes/contexts.js";
import { mcpRoute } from "./routes/mcp.js";
import { notesRoute } from "./routes/notes.js";
import { noteTagsRoute } from "./routes/note-tags.js";
import { notebooksRoute, noteSectionsRoute } from "./routes/notebooks.js";
import { planningBlocksRoute } from "./routes/planning-blocks.js";
import { projectsRoute } from "./routes/projects.js";
import { remindersRoute } from "./routes/reminders.js";
import { searchRoute } from "./routes/search.js";
import { settingsRoute } from "./routes/settings.js";
import { foldersRoute, tasksRoute } from "./routes/tasks.js";
import { filesRoute } from "./routes/files.js";
import { authTokensRoute } from "./routes/auth-tokens.js";
import { pruneExpiredSessions } from "./lib/session.js";
import { timeRoute } from "./routes/time.js";
import { workRoute } from "./routes/work.js";
import { startReminderScheduler } from "./services/reminder-scheduler.js";
import { startGoogleSyncScheduler } from "./services/google-sync-scheduler.js";
import { handleGoogleCalendarPush } from "./routes/google-push.js";

loadEnvFile();
migrate();
await seedIfEmpty();
startReminderScheduler();
startGoogleSyncScheduler(60_000);

pruneExpiredSessions();
setInterval(pruneExpiredSessions, 6 * 3600_000).unref();

const app = new Hono();

app.use("*", logger());
app.use(
  "*",
  cors({
    origin: corsOrigins(),
    allowHeaders: ["Content-Type", "X-File-Name", "X-DMS-CSRF", "Authorization"],
    credentials: true,
  }),
);

app.get("/health", (c) => c.json({ ok: true, service: "dms-planner-api" }));

/** Google Calendar push — must stay unauthenticated (no X-User-Id). */
app.post("/api/integrations/google/push", (c) => handleGoogleCalendarPush(c));

app.get("/auth/me", authMiddleware, (c) => {
  return c.json(c.get("user"));
});

app.route("/auth", authRoute);

const api = new Hono();
api.use("*", authMiddleware);
api.use("*", ownershipMiddleware);
api.route("/folders", foldersRoute);
api.route("/files", filesRoute);
api.route("/auth-tokens", authTokensRoute);
api.route("/tasks", tasksRoute);
api.route("/projects", projectsRoute);
api.route("/goals", goalsRoute);
api.route("/contexts", contextsRoute);
  api.route("/notes", notesRoute);
  api.route("/note-tags", noteTagsRoute);
  api.route("/notebooks", notebooksRoute);
  api.route("/note-sections", noteSectionsRoute);
api.route("/calendars", calendarsRoute);
api.route("/events", eventsRoute);
api.route("/planning-blocks", planningBlocksRoute);
api.route("/reminders", remindersRoute);
api.route("/settings", settingsRoute);
api.route("/dependencies", dependenciesRoute);
api.route("/search", searchRoute);
api.route("/knowledge", knowledgeRoute);
api.route("/flashcards", flashcardsRoute);
api.route("/time", timeRoute);
api.route("/work", workRoute);
api.route("/analytics", analyticsRoute);
api.route("/ai-scheduling", aiSchedulingRoute);
api.route("/collaboration", collaborationRoute);
api.route("/devices", devicesRoute);
api.route("/notifications", notificationsRoute);
api.route("/push", pushRoute);
api.route("/integrations", integrationsRoute);
api.route("/mcp", mcpRoute);

app.route("/api", api);

const port = Number(process.env.PORT ?? 8787);
console.log(`DMS Planner API listening on http://localhost:${port}`);
// Dev auth (DMS_DEV_AUTH=1) trusts a header, so never expose it beyond this machine.
const hostname = process.env.DMS_DEV_AUTH === "1" ? "127.0.0.1" : undefined;
if (hostname) console.warn("DMS_DEV_AUTH=1: development auth enabled, listening on 127.0.0.1 only");
serve({ fetch: app.fetch, port, hostname });
