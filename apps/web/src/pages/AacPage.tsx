import { useMemo, useState } from "react";
import SpeakButton from "../components/SpeakButton";
import {
  AAC_LOCALES,
  getAacPack,
  isAacLocale,
  type AacLocale,
} from "../lib/aacLexicon";
import {
  predictNext,
  sentenceFromTokens,
  tokenizeSentence,
} from "../lib/aacPredict";

const LOCALE_KEY = "dms_aac_locale";

function readStoredLocale(): AacLocale {
  try {
    const raw = localStorage.getItem(LOCALE_KEY);
    if (raw && isAacLocale(raw)) return raw;
  } catch {
    /* ignore */
  }
  return "en";
}

export default function AacPage() {
  const [locale, setLocale] = useState<AacLocale>(() => readStoredLocale());
  const [tokens, setTokens] = useState<string[]>([]);
  const [draft, setDraft] = useState("");

  const pack = getAacPack(locale);

  const suggestions = useMemo(
    () => predictNext(tokens, { limit: 28, prefix: draft, locale }),
    [tokens, draft, locale],
  );

  const topP = suggestions[0]?.p ?? 1;
  const sentence = sentenceFromTokens(tokens);

  function changeLocale(next: AacLocale) {
    setLocale(next);
    try {
      localStorage.setItem(LOCALE_KEY, next);
    } catch {
      /* ignore */
    }
    setTokens([]);
    setDraft("");
  }

  function addWord(word: string) {
    const clean = word.trim();
    if (!clean) return;
    setTokens((t) => [...t, clean]);
    setDraft("");
  }

  function commitDraft() {
    const parts = tokenizeSentence(draft);
    if (parts.length === 0) return;
    setTokens((t) => [...t, ...parts]);
    setDraft("");
  }

  function removeAt(index: number) {
    setTokens((t) => t.filter((_, i) => i !== index));
  }

  function backspace() {
    if (draft) {
      setDraft((d) => d.slice(0, -1));
      return;
    }
    setTokens((t) => t.slice(0, -1));
  }

  function clearAll() {
    setTokens([]);
    setDraft("");
  }

  const copy =
    locale === "he"
      ? {
          empty: "התחל עם מילה…",
          type: "הקלד מילה",
          starters: "התחלה",
          next: "המשך",
          none: "אין התאמות — לחץ Enter כדי להוסיף.",
          backspace: "מחק",
          clear: "נקה",
          speak: "דבר",
        }
      : locale === "es"
        ? {
            empty: "Empieza con una palabra…",
            type: "Escribe una palabra",
            starters: "Inicio",
            next: "Siguientes",
            none: "Sin coincidencias — pulsa Enter para añadir lo escrito.",
            backspace: "Backspace",
            clear: "Clear",
            speak: "Speak",
          }
        : {
            empty: "Start with a word…",
            type: "Type a word",
            starters: "Starters",
            next: "Next words",
            none: "No matches — press Enter to add what you typed.",
            backspace: "Backspace",
            clear: "Clear",
            speak: "Speak",
          };

  return (
    <div className="page aac-page" dir={pack.dir} lang={pack.speakLanguage}>
      <div className="page-head aac-page-head">
        <div>
          <h1>Words</h1>
          <p>Tap or type — suggestions ranked by likelihood.</p>
        </div>
        <label className="aac-locale">
          <span className="sr-only">Language</span>
          <select
            className="input"
            value={locale}
            aria-label="Word board language"
            onChange={(e) => changeLocale(e.target.value as AacLocale)}
          >
            {AAC_LOCALES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section className="aac-sentence" aria-label="Sentence">
        <div className="aac-token-row">
          {tokens.length === 0 && !draft ? (
            <span className="aac-placeholder">{copy.empty}</span>
          ) : null}
          {tokens.map((w, i) => (
            <button
              key={`${w}-${i}`}
              type="button"
              className="aac-token"
              onClick={() => removeAt(i)}
              title="Remove word"
            >
              {w}
            </button>
          ))}
          <input
            className="input aac-draft"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitDraft();
              } else if (e.key === " " && draft.trim()) {
                e.preventDefault();
                commitDraft();
              } else if (e.key === "Backspace" && !draft) {
                e.preventDefault();
                backspace();
              }
            }}
            placeholder={tokens.length ? "…" : copy.type}
            aria-label="Type a word"
            lang={pack.speakLanguage}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
        <div className="aac-actions">
          <button type="button" className="btn secondary" onClick={backspace}>
            {copy.backspace}
          </button>
          <button type="button" className="btn secondary" onClick={clearAll}>
            {copy.clear}
          </button>
          <SpeakButton
            key={locale}
            text={sentence || draft}
            language={pack.speakLanguage}
            label={copy.speak}
          />
        </div>
      </section>

      <section className="aac-suggestions" aria-label="Suggested words">
        <h2 className="aac-suggestions-label">
          {tokens.length === 0 ? copy.starters : copy.next}
        </h2>
        <div className="aac-chip-grid">
          {suggestions.map(({ word, p }) => {
            const rel = topP > 0 ? p / topP : 1;
            const pct = Math.round(p * 100);
            return (
              <button
                key={word}
                type="button"
                className="aac-chip"
                onClick={() => addWord(word)}
                title={`${pct}%`}
                aria-label={`${word}, ${pct} percent`}
                style={{
                  opacity: 0.48 + 0.52 * rel,
                  ["--aac-p" as string]: String(rel),
                }}
              >
                <span className="aac-chip-word">{word}</span>
                <span className="aac-chip-p" aria-hidden="true">
                  {pct}%
                </span>
                <span
                  className="aac-chip-bar"
                  style={{ transform: `scaleX(${rel})` }}
                />
              </button>
            );
          })}
          {suggestions.length === 0 && <p className="empty">{copy.none}</p>}
        </div>
      </section>
    </div>
  );
}
