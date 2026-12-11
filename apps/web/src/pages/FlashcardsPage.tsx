import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  FLASHCARD_LANGUAGES,
  type Flashcard,
  type FlashcardLanguage,
  type FlashcardReviewGrade,
} from "@dms/shared";
import {
  api,
  type FlashcardDeckSummary,
  type FlashcardDueItem,
} from "../api/client";
import MakeFlashcardDialog from "../components/MakeFlashcardDialog";
import SpeakButton from "../components/SpeakButton";

type Tab = "review" | "decks" | "cards";

const GRADES: {
  id: FlashcardReviewGrade;
  label: string;
  hint: string;
  key: string;
}[] = [
  { id: "again", label: "Again", hint: "Forgot", key: "1" },
  { id: "hard", label: "Hard", hint: "Tough", key: "2" },
  { id: "good", label: "Good", hint: "Knew it", key: "3" },
  { id: "easy", label: "Easy", hint: "Too easy", key: "4" },
];

export default function FlashcardsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "review";
  const deckFilter = params.get("deck") || "";

  const [stats, setStats] = useState({ due: 0, total: 0, decks: 0 });
  const [decks, setDecks] = useState<FlashcardDeckSummary[]>([]);
  const [queue, setQueue] = useState<FlashcardDueItem[]>([]);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newDeckName, setNewDeckName] = useState("");
  const [newDeckLang, setNewDeckLang] = useState<FlashcardLanguage>("en-US");

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params);
    next.set("tab", t);
    setParams(next, { replace: true });
  };

  const refresh = useCallback(async () => {
    try {
      const [s, d, due, all] = await Promise.all([
        api.flashcards.stats(),
        api.flashcards.listDecks(),
        api.flashcards.due({
          deckId: deckFilter || undefined,
          limit: 50,
        }),
        api.flashcards.listCards({
          deckId: deckFilter || undefined,
        }),
      ]);
      setStats(s);
      setDecks(d);
      setQueue(due);
      setCards(all);
      setIndex(0);
      setFlipped(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    }
  }, [deckFilter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const current = queue[index] ?? null;
  const remaining = Math.max(queue.length - index, 0);
  const progressLabel = useMemo(() => {
    if (!queue.length) return "Nothing due";
    return `${reviewed} done · ${remaining} left`;
  }, [queue.length, reviewed, remaining]);

  const grade = useCallback(
    async (g: FlashcardReviewGrade) => {
      const currentCard = queue[index];
      if (!currentCard) return;
      await api.flashcards.review(currentCard.id, { grade: g });
      setReviewed((n) => n + 1);
      setFlipped(false);
      if (index + 1 >= queue.length) {
        await refresh();
        setReviewed(0);
      } else {
        setIndex((i) => i + 1);
      }
    },
    [queue, index, refresh],
  );

  useEffect(() => {
    if (tab !== "review") return;
    function onKey(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === "INPUT" ||
          e.target.tagName === "TEXTAREA" ||
          e.target.tagName === "SELECT" ||
          e.target.isContentEditable)
      ) {
        return;
      }
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (!flipped) setFlipped(true);
        return;
      }
      if (!flipped) return;
      const hit = GRADES.find((g) => g.key === e.key);
      if (hit) {
        e.preventDefault();
        void grade(hit.id);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, flipped, grade]);

  async function createDeck() {
    if (!newDeckName.trim()) return;
    await api.flashcards.createDeck({
      name: newDeckName.trim(),
      language: newDeckLang,
    });
    setNewDeckName("");
    await refresh();
  }

  async function removeDeck(id: string) {
    if (!confirm("Delete this deck and all its cards?")) return;
    await api.flashcards.removeDeck(id);
    if (deckFilter === id) {
      const next = new URLSearchParams(params);
      next.delete("deck");
      setParams(next, { replace: true });
    }
    await refresh();
  }

  async function removeCard(id: string) {
    if (!confirm("Delete this card?")) return;
    await api.flashcards.removeCard(id);
    await refresh();
  }

  return (
    <div className="flashcards-page">
      <div className="page-head">
        <div>
          <h1>Flashcards</h1>
          <p>
            {stats.due} due · {stats.total} cards · {stats.decks} decks
          </p>
        </div>
        <div className="cal-toolbar">
          <div className="note-view-toggle" role="group" aria-label="View">
            <button
              type="button"
              className={tab === "review" ? "active" : ""}
              onClick={() => setTab("review")}
            >
              Review
            </button>
            <button
              type="button"
              className={tab === "decks" ? "active" : ""}
              onClick={() => setTab("decks")}
            >
              Decks
            </button>
            <button
              type="button"
              className={tab === "cards" ? "active" : ""}
              onClick={() => setTab("cards")}
            >
              Cards
            </button>
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => setCreateOpen(true)}
          >
            Create card
          </button>
          <Link className="btn secondary" to="/notes">
            Notes
          </Link>
        </div>
      </div>

      <p className="knowledge-tip">
        From a note, select text and tap <strong>Card</strong>, or type{" "}
        <kbd>/card</kbd>. Space flips · 1–4 grades on desktop.
      </p>

      {error && <p className="settings-field-error">{error}</p>}

      {deckFilter && (
        <p className="entity-meta">
          Filtering deck{" "}
          {decks.find((d) => d.id === deckFilter)?.name ?? deckFilter}{" "}
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              const next = new URLSearchParams(params);
              next.delete("deck");
              setParams(next, { replace: true });
            }}
          >
            Clear
          </button>
        </p>
      )}

      {tab === "review" && (
        <section className="flashcard-review">
          <div className="flashcard-progress">{progressLabel}</div>
          {!current ? (
            <div className="flashcard-empty">
              <h2>You're caught up</h2>
              <p>No cards due. Create one from Notes or the button above.</p>
              <button
                type="button"
                className="btn"
                onClick={() => setCreateOpen(true)}
              >
                Create card
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                className={`flashcard-face ${flipped ? "flipped" : ""}`}
                onClick={() => setFlipped((v) => !v)}
                aria-label={flipped ? "Show front" : "Show answer"}
              >
                <span className="flashcard-deck-tag">{current.deckName}</span>
                <span className="flashcard-side-label">
                  {flipped ? "Answer" : "Question"}
                </span>
                <span className="flashcard-text">
                  {flipped ? current.displayBack : current.displayFront}
                </span>
                <span className="flashcard-hint">
                  {flipped ? "Tap a grade below" : "Tap or Space to flip"}
                </span>
              </button>

              <SpeakButton
                text={
                  flipped ? current.displayBack : current.displayFront
                }
                language={current.effectiveLanguage}
              />

              {flipped ? (
                <div className="flashcard-grades" role="group" aria-label="Grade">
                  {GRADES.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className={`btn flashcard-grade grade-${g.id}`}
                      onClick={() => void grade(g.id)}
                    >
                      <span className="grade-label">{g.label}</span>
                      <span className="grade-hint">
                        {g.hint} · {g.key}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <button
                  type="button"
                  className="btn flashcard-reveal"
                  onClick={() => setFlipped(true)}
                >
                  Show answer
                </button>
              )}
            </>
          )}
        </section>
      )}

      {tab === "decks" && (
        <section className="flashcard-decks">
          <div className="flashcard-new-deck">
            <input
              className="input"
              placeholder="New deck name"
              value={newDeckName}
              onChange={(e) => setNewDeckName(e.target.value)}
            />
            <select
              className="input"
              value={newDeckLang}
              onChange={(e) =>
                setNewDeckLang(e.target.value as FlashcardLanguage)
              }
            >
              {FLASHCARD_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!newDeckName.trim()}
              onClick={() => void createDeck()}
            >
              Add deck
            </button>
          </div>
          <ul className="flashcard-deck-list">
            {decks.map((d) => (
              <li key={d.id}>
                <div>
                  <strong>{d.name}</strong>
                  <span className="entity-meta">
                    {d.dueCount} due · {d.cardCount} cards · {d.language}
                  </span>
                </div>
                <div className="flashcard-deck-actions">
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => {
                      const next = new URLSearchParams(params);
                      next.set("tab", "review");
                      next.set("deck", d.id);
                      setParams(next);
                    }}
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    className="btn ghost danger"
                    onClick={() => void removeDeck(d.id)}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
            {decks.length === 0 && (
              <li className="empty">No decks yet — create a card to start.</li>
            )}
          </ul>
        </section>
      )}

      {tab === "cards" && (
        <section className="flashcard-card-list">
          {cards.map((card) => (
            <article key={card.id} className="flashcard-card-row">
              <div>
                <strong>{card.front}</strong>
                <span className="entity-meta">{card.back}</span>
                <span className="entity-meta">
                  Due {new Date(card.dueAt).toLocaleString()} · ease{" "}
                  {card.easeFactor.toFixed(2)}
                </span>
              </div>
              <button
                type="button"
                className="btn ghost danger"
                onClick={() => void removeCard(card.id)}
              >
                Delete
              </button>
            </article>
          ))}
          {cards.length === 0 && (
            <div className="empty">No cards in this view.</div>
          )}
        </section>
      )}

      <MakeFlashcardDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => void refresh()}
      />
    </div>
  );
}
