import { Hono } from "hono";
import { and, asc, eq, lte } from "drizzle-orm";
import {
  CreateFlashcardDeckInputSchema,
  CreateFlashcardInputSchema,
  FlashcardLanguageSchema,
  FlashcardTtsInputSchema,
  ReviewFlashcardInputSchema,
  UpdateFlashcardDeckInputSchema,
  UpdateFlashcardInputSchema,
  detectFlashcardLanguage,
  renderClozePrompt,
  type Flashcard,
  type FlashcardDeck,
  type FlashcardLanguage,
} from "@dms/shared";
import { db } from "../db/client.js";
import { flashcardDecks, flashcards } from "../db/schema.js";
import { canUseBilledCompute } from "../lib/access.js";
import { applySm2 } from "../services/sm2.js";
import { id, nowIso } from "../util.js";

export const flashcardsRoute = new Hono();

function toDeck(row: typeof flashcardDecks.$inferSelect): FlashcardDeck {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    language: FlashcardLanguageSchema.parse(row.language),
    noteId: row.noteId,
    folderId: row.folderId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toCard(row: typeof flashcards.$inferSelect): Flashcard {
  return {
    id: row.id,
    userId: row.userId,
    deckId: row.deckId,
    noteId: row.noteId,
    cardType: row.cardType === "cloze" ? "cloze" : "basic",
    front: row.front,
    back: row.back,
    clozeText: row.clozeText,
    language: row.language
      ? FlashcardLanguageSchema.parse(row.language)
      : null,
    easeFactor: row.easeFactor / 1000,
    intervalDays: row.intervalDays,
    repetitions: row.repetitions,
    dueAt: row.dueAt,
    lastReviewedAt: row.lastReviewedAt,
    suspended: row.suspended,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function resolveDisplay(card: Flashcard): { front: string; back: string } {
  if (card.cardType === "cloze" && card.clozeText) {
    return renderClozePrompt(card.clozeText);
  }
  return { front: card.front, back: card.back };
}

function ensureDeck(
  userId: string,
  opts: {
    deckId?: string;
    deckName?: string;
    noteId?: string | null;
    language?: FlashcardLanguage;
  },
) {
  if (opts.deckId) {
    const existing = db
      .select()
      .from(flashcardDecks)
      .where(
        and(
          eq(flashcardDecks.id, opts.deckId),
          eq(flashcardDecks.userId, userId),
        ),
      )
      .get();
    if (!existing) throw new Error("Deck not found");
    return existing;
  }

  const name = opts.deckName?.trim() || "General";
  const byName = db
    .select()
    .from(flashcardDecks)
    .where(and(eq(flashcardDecks.userId, userId), eq(flashcardDecks.name, name)))
    .get();
  if (byName) return byName;

  const ts = nowIso();
  const row = {
    id: id("fdeck"),
    userId,
    name,
    language: opts.language ?? "en-US",
    noteId: opts.noteId ?? null,
    folderId: null as string | null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(flashcardDecks).values(row).run();
  return row;
}

flashcardsRoute.get("/stats", (c) => {
  const user = c.get("user");
  const now = nowIso();
  const due = db
    .select()
    .from(flashcards)
    .where(
      and(
        eq(flashcards.userId, user.id),
        eq(flashcards.suspended, false),
        lte(flashcards.dueAt, now),
      ),
    )
    .all();
  const total = db
    .select()
    .from(flashcards)
    .where(eq(flashcards.userId, user.id))
    .all().length;
  const decks = db
    .select()
    .from(flashcardDecks)
    .where(eq(flashcardDecks.userId, user.id))
    .all().length;
  return c.json({ due: due.length, total, decks });
});

flashcardsRoute.get("/decks", (c) => {
  const user = c.get("user");
  const rows = db
    .select()
    .from(flashcardDecks)
    .where(eq(flashcardDecks.userId, user.id))
    .orderBy(asc(flashcardDecks.name))
    .all();
  const cards = db
    .select()
    .from(flashcards)
    .where(eq(flashcards.userId, user.id))
    .all();
  const now = nowIso();
  return c.json(
    rows.map((d) => {
      const inDeck = cards.filter((x) => x.deckId === d.id);
      return {
        ...toDeck(d),
        cardCount: inDeck.length,
        dueCount: inDeck.filter(
          (x) => !x.suspended && x.dueAt <= now,
        ).length,
      };
    }),
  );
});

flashcardsRoute.post("/decks", async (c) => {
  const user = c.get("user");
  const body = CreateFlashcardDeckInputSchema.parse(await c.req.json());
  const ts = nowIso();
  const row = {
    id: id("fdeck"),
    userId: user.id,
    name: body.name.trim(),
    language: body.language ?? "en-US",
    noteId: body.noteId ?? null,
    folderId: body.folderId ?? null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(flashcardDecks).values(row).run();
  return c.json(toDeck(row), 201);
});

flashcardsRoute.patch("/decks/:deckId", async (c) => {
  const user = c.get("user");
  const deckId = c.req.param("deckId");
  const body = UpdateFlashcardDeckInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(flashcardDecks)
    .where(
      and(eq(flashcardDecks.id, deckId), eq(flashcardDecks.userId, user.id)),
    )
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const patch = {
    name: body.name?.trim() ?? existing.name,
    language: body.language ?? existing.language,
    noteId: body.noteId !== undefined ? body.noteId : existing.noteId,
    folderId: body.folderId !== undefined ? body.folderId : existing.folderId,
    updatedAt: nowIso(),
  };
  db.update(flashcardDecks)
    .set(patch)
    .where(eq(flashcardDecks.id, deckId))
    .run();
  return c.json(toDeck({ ...existing, ...patch }));
});

flashcardsRoute.delete("/decks/:deckId", (c) => {
  const user = c.get("user");
  const deckId = c.req.param("deckId");
  const existing = db
    .select()
    .from(flashcardDecks)
    .where(
      and(eq(flashcardDecks.id, deckId), eq(flashcardDecks.userId, user.id)),
    )
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  db.delete(flashcards).where(eq(flashcards.deckId, deckId)).run();
  db.delete(flashcardDecks).where(eq(flashcardDecks.id, deckId)).run();
  return c.json({ ok: true });
});

flashcardsRoute.get("/cards", (c) => {
  const user = c.get("user");
  const deckId = c.req.query("deckId");
  const noteId = c.req.query("noteId");
  const dueOnly = c.req.query("due") === "1" || c.req.query("due") === "true";
  const now = nowIso();
  let rows = db
    .select()
    .from(flashcards)
    .where(eq(flashcards.userId, user.id))
    .orderBy(asc(flashcards.dueAt))
    .all();
  if (deckId) rows = rows.filter((r) => r.deckId === deckId);
  if (noteId) rows = rows.filter((r) => r.noteId === noteId);
  if (dueOnly) {
    rows = rows.filter((r) => !r.suspended && r.dueAt <= now);
  }
  return c.json(rows.map(toCard));
});

flashcardsRoute.get("/due", (c) => {
  const user = c.get("user");
  const deckId = c.req.query("deckId");
  const limit = Math.min(Number(c.req.query("limit") ?? 40) || 40, 100);
  const now = nowIso();
  let rows = db
    .select()
    .from(flashcards)
    .where(
      and(
        eq(flashcards.userId, user.id),
        eq(flashcards.suspended, false),
        lte(flashcards.dueAt, now),
      ),
    )
    .orderBy(asc(flashcards.dueAt))
    .all();
  if (deckId) rows = rows.filter((r) => r.deckId === deckId);
  const decks = db
    .select()
    .from(flashcardDecks)
    .where(eq(flashcardDecks.userId, user.id))
    .all();
  const deckById = new Map(decks.map((d) => [d.id, d]));
  return c.json(
    rows.slice(0, limit).map((row) => {
      const card = toCard(row);
      const display = resolveDisplay(card);
      const deck = deckById.get(row.deckId);
      return {
        ...card,
        displayFront: display.front,
        displayBack: display.back,
        deckName: deck?.name ?? "Deck",
        effectiveLanguage: (card.language ??
          (deck
            ? FlashcardLanguageSchema.parse(deck.language)
            : "en-US")) as FlashcardLanguage,
      };
    }),
  );
});

flashcardsRoute.post("/cards", async (c) => {
  const user = c.get("user");
  const body = CreateFlashcardInputSchema.parse(await c.req.json());
  const cardType = body.cardType ?? (body.clozeText ? "cloze" : "basic");
  let front = body.front.trim();
  let back = (body.back ?? "").trim();
  let clozeText = body.clozeText?.trim() || null;

  if (cardType === "cloze") {
    clozeText = clozeText || front;
    const rendered = renderClozePrompt(clozeText);
    front = rendered.front;
    back = rendered.back;
  } else if (!back) {
    return c.json({ error: "Back side required for basic cards" }, 400);
  }

  const detected = detectFlashcardLanguage(`${front} ${back} ${clozeText ?? ""}`);
  let deck;
  try {
    deck = ensureDeck(user.id, {
      deckId: body.deckId,
      deckName: body.deckName,
      noteId: body.noteId,
      language: body.language ?? detected,
    });
  } catch {
    return c.json({ error: "Deck not found" }, 404);
  }

  const ts = nowIso();
  const row = {
    id: id("fcard"),
    userId: user.id,
    deckId: deck.id,
    noteId: body.noteId ?? null,
    cardType,
    front,
    back,
    clozeText,
    language: body.language === undefined ? null : body.language,
    easeFactor: 2500,
    intervalDays: 0,
    repetitions: 0,
    dueAt: ts,
    lastReviewedAt: null as string | null,
    suspended: false,
    createdAt: ts,
    updatedAt: ts,
  };
  db.insert(flashcards).values(row).run();
  return c.json(toCard(row), 201);
});

flashcardsRoute.patch("/cards/:cardId", async (c) => {
  const user = c.get("user");
  const cardId = c.req.param("cardId");
  const body = UpdateFlashcardInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(flashcards)
    .where(and(eq(flashcards.id, cardId), eq(flashcards.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  if (body.deckId) {
    const deck = db
      .select()
      .from(flashcardDecks)
      .where(
        and(
          eq(flashcardDecks.id, body.deckId),
          eq(flashcardDecks.userId, user.id),
        ),
      )
      .get();
    if (!deck) return c.json({ error: "Deck not found" }, 404);
  }

  let front = body.front?.trim() ?? existing.front;
  let back = body.back?.trim() ?? existing.back;
  let clozeText =
    body.clozeText !== undefined ? body.clozeText : existing.clozeText;
  const cardType = body.cardType ?? existing.cardType;
  if (cardType === "cloze" && clozeText) {
    const rendered = renderClozePrompt(clozeText);
    front = rendered.front;
    back = rendered.back;
  }

  const patch = {
    deckId: body.deckId ?? existing.deckId,
    noteId: body.noteId !== undefined ? body.noteId : existing.noteId,
    cardType,
    front,
    back,
    clozeText,
    language:
      body.language !== undefined ? body.language : existing.language,
    suspended:
      body.suspended !== undefined ? body.suspended : existing.suspended,
    updatedAt: nowIso(),
  };
  db.update(flashcards).set(patch).where(eq(flashcards.id, cardId)).run();
  return c.json(toCard({ ...existing, ...patch }));
});

flashcardsRoute.delete("/cards/:cardId", (c) => {
  const user = c.get("user");
  const cardId = c.req.param("cardId");
  const existing = db
    .select()
    .from(flashcards)
    .where(and(eq(flashcards.id, cardId), eq(flashcards.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);
  db.delete(flashcards).where(eq(flashcards.id, cardId)).run();
  return c.json({ ok: true });
});

flashcardsRoute.post("/cards/:cardId/review", async (c) => {
  const user = c.get("user");
  const cardId = c.req.param("cardId");
  const body = ReviewFlashcardInputSchema.parse(await c.req.json());
  const existing = db
    .select()
    .from(flashcards)
    .where(and(eq(flashcards.id, cardId), eq(flashcards.userId, user.id)))
    .get();
  if (!existing) return c.json({ error: "Not found" }, 404);

  const next = applySm2(
    {
      easeFactor: existing.easeFactor,
      intervalDays: existing.intervalDays,
      repetitions: existing.repetitions,
    },
    body.grade,
  );
  const patch = {
    easeFactor: next.easeFactor,
    intervalDays: next.intervalDays,
    repetitions: next.repetitions,
    dueAt: next.dueAt,
    lastReviewedAt: next.lastReviewedAt,
    updatedAt: nowIso(),
  };
  db.update(flashcards).set(patch).where(eq(flashcards.id, cardId)).run();
  return c.json(toCard({ ...existing, ...patch }));
});

/** Google Cloud TTS when GOOGLE_TTS_API_KEY is set; else Translate TTS fallback. */
flashcardsRoute.post("/tts", async (c) => {
  const body = FlashcardTtsInputSchema.parse(await c.req.json());
  const apiKey = process.env.GOOGLE_TTS_API_KEY?.trim();
  const text = body.text.slice(0, 5000);

  // Voice names + Google languageCode (sometimes differs from our UI locale ids).
  const voiceMap: Record<
    FlashcardLanguage,
    { languageCode: string; name: string; fallbackName?: string }
  > = {
    "en-US": { languageCode: "en-US", name: "en-US-Neural2-C" },
    "es-ES": { languageCode: "es-ES", name: "es-ES-Neural2-A" },
    "fr-FR": { languageCode: "fr-FR", name: "fr-FR-Neural2-A" },
    "de-DE": { languageCode: "de-DE", name: "de-DE-Neural2-A" },
    "it-IT": { languageCode: "it-IT", name: "it-IT-Neural2-A" },
    "pt-BR": { languageCode: "pt-BR", name: "pt-BR-Neural2-A" },
    "zh-CN": { languageCode: "cmn-CN", name: "cmn-CN-Wavenet-A" },
    "ja-JP": { languageCode: "ja-JP", name: "ja-JP-Neural2-B" },
    "ko-KR": { languageCode: "ko-KR", name: "ko-KR-Neural2-A" },
    "ar-SA": { languageCode: "ar-XA", name: "ar-XA-Wavenet-A" },
    "he-IL": {
      languageCode: "he-IL",
      name: "he-IL-Wavenet-A",
      fallbackName: "he-IL-Standard-A",
    },
    "hi-IN": { languageCode: "hi-IN", name: "hi-IN-Neural2-A" },
    "ru-RU": { languageCode: "ru-RU", name: "ru-RU-Wavenet-A" },
  };

  /** Locale tags for Translate TTS (works without a Cloud TTS API key). */
  const translateTl: Record<FlashcardLanguage, string> = {
    "en-US": "en",
    "es-ES": "es",
    "fr-FR": "fr",
    "de-DE": "de",
    "it-IT": "it",
    "pt-BR": "pt",
    "zh-CN": "zh-CN",
    "ja-JP": "ja",
    "ko-KR": "ko",
    "ar-SA": "ar",
    "he-IL": "he",
    "hi-IN": "hi",
    "ru-RU": "ru",
  };

  async function viaTranslate(): Promise<Response | null> {
    // Translate TTS rejects very long queries; keep pronunciation snippets short.
    const q = text.slice(0, 180);
    const url =
      `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob` +
      `&tl=${encodeURIComponent(translateTl[body.language])}` +
      `&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "audio/mpeg,*/*",
      },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 64) return null;
    return c.json({
      provider: "translate",
      mimeType: "audio/mpeg",
      audioContent: buf.toString("base64"),
    });
  }

  if (apiKey && canUseBilledCompute(c.get("user").email)) {
    const voice = voiceMap[body.language];
    const speakingRate = body.rate ?? 1;
    const synthesize = (name: string) =>
      fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            input: { text },
            voice: {
              languageCode: voice.languageCode,
              name,
            },
            audioConfig: {
              audioEncoding: "MP3",
              speakingRate,
            },
          }),
        },
      );

    let res = await synthesize(voice.name);
    if (!res.ok && voice.fallbackName) {
      res = await synthesize(voice.fallbackName);
    }

    if (res.ok) {
      const data = (await res.json()) as { audioContent?: string };
      if (data.audioContent) {
        return c.json({
          provider: "google",
          mimeType: "audio/mpeg",
          audioContent: data.audioContent,
        });
      }
    }
    // Fall through to Translate TTS if Cloud TTS fails.
  }

  const translated = await viaTranslate();
  if (translated) return translated;

  return c.json(
    {
      error: apiKey ? "Google TTS failed" : "Google TTS not configured",
      provider: "none",
      hint: "Set GOOGLE_TTS_API_KEY or use browser speechSynthesis",
    },
    apiKey ? 502 : 501,
  );
});
