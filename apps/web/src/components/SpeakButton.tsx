import { useEffect, useState } from "react";
import {
  detectFlashcardLanguage,
  FLASHCARD_LANGUAGES,
  type FlashcardLanguage,
} from "@dms/shared";
import {
  getStoredTtsLanguage,
  getStoredTtsRate,
  setStoredTtsLanguage,
  setStoredTtsRate,
  speakText,
  stopSpeaking,
} from "../lib/tts";
import { useUiPrefs } from "../hooks/useUiPrefs";

type Props = {
  text: string;
  /** Deck/card default — used as initial value; user can still change for speaking. */
  language?: FlashcardLanguage | null;
  className?: string;
  label?: string;
};

function resolveSpeakLanguage(
  text: string,
  language?: FlashcardLanguage | null,
): FlashcardLanguage {
  if (language) return language;
  const detected = detectFlashcardLanguage(text);
  // Prefer script detection over a stale stored English default.
  if (detected !== "en-US") return detected;
  return getStoredTtsLanguage() ?? "en-US";
}

export default function SpeakButton({
  text,
  language,
  className,
  label = "Speak",
}: Props) {
  const { prefs, patchUiPrefs } = useUiPrefs();
  const [busy, setBusy] = useState(false);
  const [rate, setRate] = useState(
    () => prefs.ttsRate ?? getStoredTtsRate(),
  );
  const [lang, setLang] = useState<FlashcardLanguage>(() =>
    resolveSpeakLanguage(text, language),
  );
  const [userPickedLang, setUserPickedLang] = useState(false);

  useEffect(() => {
    if (prefs.ttsRate != null) setRate(prefs.ttsRate);
  }, [prefs.ttsRate]);

  useEffect(() => {
    if (userPickedLang) return;
    // Explicit content language (deck / AAC board) wins over stored TTS pref.
    if (language) {
      setLang(language);
      return;
    }
    if (prefs.ttsLang) {
      setLang(prefs.ttsLang as FlashcardLanguage);
      return;
    }
    setLang(resolveSpeakLanguage(text, language));
  }, [language, text, userPickedLang, prefs.ttsLang]);

  async function onSpeak() {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await speakText(text, { language: lang, rate });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className ?? "speak-controls"}>
      <button
        type="button"
        className="btn secondary speak-btn"
        disabled={busy || !text.trim()}
        onClick={() => void onSpeak()}
        title="Pronounce aloud"
      >
        {busy ? "…" : "🔊"} {label}
      </button>
      <label className="speak-lang">
        <span className="sr-only">Language</span>
        <select
          className="input"
          value={lang}
          aria-label="Pronunciation language"
          onChange={(e) => {
            const v = e.target.value as FlashcardLanguage;
            setUserPickedLang(true);
            setLang(v);
            setStoredTtsLanguage(v);
            void patchUiPrefs({ ttsLang: v });
          }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {FLASHCARD_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <label className="speak-rate">
        <span className="sr-only">Rate</span>
        <input
          type="range"
          min={0.6}
          max={1.4}
          step={0.1}
          value={rate}
          aria-label="Speech rate"
          onChange={(e) => {
            const v = Number(e.target.value);
            setRate(v);
            setStoredTtsRate(v);
            void patchUiPrefs({ ttsRate: v });
          }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          title={`Speed ${rate.toFixed(1)}×`}
        />
      </label>
      <button
        type="button"
        className="btn ghost"
        onClick={(e) => {
          e.stopPropagation();
          stopSpeaking();
        }}
        title="Stop"
      >
        Stop
      </button>
    </div>
  );
}
