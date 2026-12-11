import { eq } from "drizzle-orm";
import { db, migrate } from "./client.js";
import {
  calendars,
  contexts,
  externalAccounts,
  folders,
  notebooks,
  noteSections,
  notes,
  users,
} from "./schema.js";
import { id, nowIso } from "../util.js";
import { rebuildLinks } from "../services/note-links.js";
import { NOTEBOOK_COLORS } from "../services/notebooks.js";
import { CONTEXT_COLORS } from "../services/contexts.js";

/** Seeded API user for Android / MCP. Web Local uses IndexedDB, not this. */
export const DEV_USER_ID = "user_dev_local";
export const DEV_USER_EMAIL = "dev@local.dmsplanner";

export async function seedIfEmpty() {
  migrate();
  const existing = db.select().from(users).where(eq(users.id, DEV_USER_ID)).all();
  if (existing.length > 0) {
    console.log(`Seed skipped — user ${DEV_USER_ID} already exists`);
    return;
  }

  const ts = nowIso();

  db.insert(users)
    .values({
      id: DEV_USER_ID,
      email: DEV_USER_EMAIL,
      displayName: "Local",
      avatarUrl: null,
      maxFolderDepth: 7,
      defaultEstimatedMinutes: 60,
      taskEstimatePresets: JSON.stringify([15, 30, 60, 120, 180]),
      enabledModules: null,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();

  const accountId = id("acct");
  db.insert(externalAccounts)
    .values({
      id: accountId,
      userId: DEV_USER_ID,
      provider: "local",
      externalUserId: "local-dev",
      email: DEV_USER_EMAIL,
      accessToken: null,
      refreshToken: null,
      tokenExpiresAt: null,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();

  db.insert(folders)
    .values({
      id: id("folder"),
      userId: DEV_USER_ID,
      parentId: null,
      name: "Inbox",
      kind: "task",
      sortOrder: 0,
      isInbox: true,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();

  db.insert(contexts)
    .values({
      id: id("ctx"),
      userId: DEV_USER_ID,
      name: "Personal",
      kind: "personal",
      color: CONTEXT_COLORS[0],
      sortOrder: 0,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();

  db.insert(calendars)
    .values([
      {
        id: id("cal"),
        userId: DEV_USER_ID,
        externalAccountId: accountId,
        provider: "local",
        name: "Personal",
        color: "#2F6F5E",
        externalCalendarId: null,
        isPrimary: true,
        isPlanning: false,
        isVisible: true,
        humanPermission: "write",
        agentPermission: "none",
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: id("cal"),
        userId: DEV_USER_ID,
        externalAccountId: accountId,
        provider: "local",
        name: "Planning",
        color: "#C45C26",
        externalCalendarId: null,
        isPrimary: false,
        isPlanning: true,
        isVisible: true,
        humanPermission: "write",
        agentPermission: "write",
        createdAt: ts,
        updatedAt: ts,
      },
    ])
    .run();

  const notebookId = id("nbook");
  const sectionQuick = id("nsec");
  const sectionIdeas = id("nsec");
  db.insert(notebooks)
    .values({
      id: notebookId,
      userId: DEV_USER_ID,
      name: "Personal",
      color: NOTEBOOK_COLORS[0],
      sortOrder: 0,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    })
    .run();
  db.insert(noteSections)
    .values([
      {
        id: sectionQuick,
        userId: DEV_USER_ID,
        notebookId,
        name: "Quick Notes",
        color: null,
        sortOrder: 0,
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: sectionIdeas,
        userId: DEV_USER_ID,
        notebookId,
        name: "Ideas",
        color: null,
        sortOrder: 1,
        createdAt: ts,
        updatedAt: ts,
      },
    ])
    .run();

  const welcomeId = id("note");
  const wikiId = id("note");
  const welcomeContent = `# Welcome to DMS Notes

OneNote-style notebooks → sections → pages.

## Tips
- Use the left rail for **notebooks** and **sections**
- Create pages in the middle column
- Write Markdown on the right; link pages with [[Wiki links]]

Try opening [[Getting started]].
`;
  const wikiContent = `## Getting started

This page was linked from [[Welcome]].

- Pin important pages
- Archive instead of deleting when unsure
- Attach notes to projects from the page inspector
`;
  db.insert(notes)
    .values([
      {
        id: welcomeId,
        userId: DEV_USER_ID,
        projectId: null,
        folderId: null,
        notebookId,
        sectionId: sectionQuick,
        title: "Welcome",
        content: welcomeContent,
        contentFormat: "markdown",
        color: null,
        pinned: true,
        sortOrder: 0,
        archived: false,
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: wikiId,
        userId: DEV_USER_ID,
        projectId: null,
        folderId: null,
        notebookId,
        sectionId: sectionIdeas,
        title: "Getting started",
        content: wikiContent,
        contentFormat: "markdown",
        color: null,
        pinned: false,
        sortOrder: 0,
        archived: false,
        createdAt: ts,
        updatedAt: ts,
      },
    ])
    .run();
  rebuildLinks(DEV_USER_ID, welcomeId, welcomeContent);
  rebuildLinks(DEV_USER_ID, wikiId, wikiContent);

  console.log(
    "Seeded local dev user, Inbox, calendars, and sample notebook notes",
  );
}

seedIfEmpty();
