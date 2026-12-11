/**
 * Uploaded files (Learn PDFs). Bytes stream straight to disk under
 * <db dir>/files/<userId>/<fileId> so a 200 MB textbook never sits in memory
 * on the 1 GB box; SQLite only holds the metadata row.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { db, dbPath } from "../db/client.js";
import { files } from "../db/schema.js";
import { id, nowIso } from "../util.js";

export const filesRoute = new Hono();

const MAX_BYTES = 300 * 1024 * 1024;
const ALLOWED_MIME = new Set(["application/pdf"]);

function fileDir(userId: string) {
  return join(dirname(dbPath), "files", userId.replace(/[^\w-]/g, "_"));
}

function filePath(userId: string, fileId: string) {
  return join(fileDir(userId), fileId.replace(/[^\w-]/g, "_"));
}

filesRoute.get("/", (c) => {
  const user = c.get("user");
  const rows = db
    .select()
    .from(files)
    .where(eq(files.userId, user.id))
    .orderBy(desc(files.createdAt))
    .all();
  return c.json(rows);
});

/** POST raw bytes. Headers: Content-Type: application/pdf, X-File-Name (URI-encoded). */
filesRoute.post("/", async (c) => {
  const user = c.get("user");
  const mime = (c.req.header("Content-Type") ?? "").split(";")[0]!.trim();
  if (!ALLOWED_MIME.has(mime)) return c.json({ error: "Only PDF files are supported" }, 415);
  const declared = Number(c.req.header("Content-Length") ?? 0);
  if (declared > MAX_BYTES) return c.json({ error: "File is larger than 300 MB" }, 413);
  const body = c.req.raw.body;
  if (!body) return c.json({ error: "Empty upload" }, 400);

  let name = "document.pdf";
  try {
    name = decodeURIComponent(c.req.header("X-File-Name") ?? name).slice(0, 255) || name;
  } catch {
    /* keep default */
  }

  const fileId = id("file");
  const path = filePath(user.id, fileId);
  await mkdir(fileDir(user.id), { recursive: true });

  let size = 0;
  const counter = Readable.fromWeb(body as unknown as WebReadableStream<Uint8Array>);
  counter.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_BYTES) counter.destroy(new Error("too large"));
  });
  try {
    await pipeline(counter, createWriteStream(path));
  } catch {
    await rm(path, { force: true });
    return c.json({ error: size > MAX_BYTES ? "File is larger than 300 MB" : "Upload failed" }, size > MAX_BYTES ? 413 : 400);
  }

  const row = { id: fileId, userId: user.id, name, mime, size, createdAt: nowIso() };
  db.insert(files).values(row).run();
  return c.json(row, 201);
});

filesRoute.get("/:fileId", async (c) => {
  const user = c.get("user");
  const fileId = c.req.param("fileId");
  const row = db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.userId, user.id)))
    .get();
  if (!row) return c.json({ error: "Not found" }, 404);
  const path = filePath(user.id, fileId);
  try {
    await stat(path);
  } catch {
    return c.json({ error: "File data missing" }, 404);
  }
  const stream = Readable.toWeb(createReadStream(path)) as unknown as ReadableStream;
  return new Response(stream, {
    headers: {
      "Content-Type": row.mime,
      "Content-Length": String(row.size),
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

filesRoute.delete("/:fileId", async (c) => {
  const user = c.get("user");
  const fileId = c.req.param("fileId");
  const row = db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.userId, user.id)))
    .get();
  if (!row) return c.json({ error: "Not found" }, 404);
  db.delete(files).where(eq(files.id, fileId)).run();
  await rm(filePath(user.id, fileId), { force: true });
  return c.json({ ok: true });
});
