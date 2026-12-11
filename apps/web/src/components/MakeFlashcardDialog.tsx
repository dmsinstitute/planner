import { useEffect, useMemo, useState } from "react";
import {
  FLASHCARD_LANGUAGES,
  detectFlashcardLanguage,
  type FlashcardLanguage,
} from "@dms/shared";
import { api } from "../api/client";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
  noteId?: string | null;
  noteTitle?: string | null;
  initialFront?: string;
  initialBack?: string;
};

export default function MakeFlashcardDialog({
  open,
  onClose,
  onCreated,
  noteId,
  noteTitle,
  initialFront = "",
  initialBack = "",
}: Props) {
  const [cardType, setCardType] = useState<"basic" | "cloze">("basic");
  const [front, setFront] = useState(initialFront);
  const [back, setBack] = useState(initialBack);
  const [clozeText, setClozeText] = useState("");
  const [deckName, setDeckName] = useState(noteTitle?.trim() || "General");
  const [deckId, setDeckId] = useState("");
  const [language, setLanguage] = useState<FlashcardLanguage | "">("");
  const [decks, setDecks] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFront(initialFront);
    setBack(initialBack);
    setClozeText(
      initialFront.includes("{{c")
        ? initialFront
        : initialFront
          ? `{{c1::${initialFront}}}`
          : "",
    );
    setCardType(initialFront.includes("{{c") ? "cloze" : "basic");
    setDeckName(noteTitle?.trim() || "General");
    setDeckId("");
    setLanguage("");
    setError(null);
    void api.flashcards.listDecks().then((rows) =>
      setDecks(rows.map((d) => ({ id: d.id, name: d.name }))),
    );
  }, [open, initialFront, initialBack, noteTitle]);

  const detected = useMemo(
    () => detectFlashcardLanguage(`${front} ${back} ${clozeText}`),
    [front, back, clozeText],
  );

  if (!open) return null;

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      await api.flashcards.createCard({
        deckId: deckId || undefined,
        deckName: deckId ? undefined : deckName.trim() || "General",
        noteId: noteId ?? null,
        cardType,
        front: cardType === "cloze" ? clozeText.trim() || front.trim() : front.trim(),
        back: cardType === "basic" ? back.trim() : undefined,
        clozeText: cardType === "cloze" ? clozeText.trim() : undefined,
        language: language || null,
      });
      onCreated?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create card");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal flashcard-modal"
        role="dialog"
        aria-label="Make flashcard"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>Make flashcard</h2>
        <p className="entity-meta">
          Tied to {noteTitle ? `“${noteTitle}”` : "your notes"} · spaced repetition
        </p>

        <div className="note-view-toggle" role="group" aria-label="Card type">
          <button
            type="button"
            className={cardType === "basic" ? "active" : ""}
            onClick={() => setCardType("basic")}
          >
            Q &amp; A
          </button>
          <button
            type="button"
            className={cardType === "cloze" ? "active" : ""}
            onClick={() => setCardType("cloze")}
          >
            Cloze
          </button>
        </div>

        {cardType === "basic" ? (
          <>
            <label>
              Front (question)
              <textarea
                className="input"
                rows={3}
                value={front}
                onChange={(e) => setFront(e.target.value)}
                placeholder="What is…?"
              />
            </label>
            <label>
              Back (answer)
              <textarea
                className="input"
                rows={3}
                value={back}
                onChange={(e) => setBack(e.target.value)}
                placeholder="Answer…"
              />
            </label>
          </>
        ) : (
          <label>
            Cloze text
            <textarea
              className="input"
              rows={4}
              value={clozeText}
              onChange={(e) => setClozeText(e.target.value)}
              placeholder="The capital of France is {{c1::Paris}}"
            />
            <span className="entity-meta">
              Wrap answers in {"{{c1::answer}}"}
            </span>
          </label>
        )}

        <label>
          Deck
          <select
            className="input"
            value={deckId}
            onChange={(e) => setDeckId(e.target.value)}
          >
            <option value="">New / named deck…</option>
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        {!deckId && (
          <label>
            Deck name
            <input
              className="input"
              value={deckName}
              onChange={(e) => setDeckName(e.target.value)}
            />
          </label>
        )}

        <label>
          Pronunciation language
          <select
            className="input"
            value={language}
            onChange={(e) =>
              setLanguage(e.target.value as FlashcardLanguage | "")
            }
          >
            <option value="">Auto ({detected})</option>
            {FLASHCARD_LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>

        {error && <p className="settings-field-error">{error}</p>}

        <div className="slash-form-actions">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            disabled={
              saving ||
              (cardType === "basic"
                ? !front.trim() || !back.trim()
                : !clozeText.trim() && !front.trim())
            }
            onClick={() => void submit()}
          >
            {saving ? "Saving…" : "Create card"}
          </button>
        </div>
      </div>
    </div>
  );
}
