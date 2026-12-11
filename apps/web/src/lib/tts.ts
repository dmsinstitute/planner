import {
  detectFlashcardLanguage,
  FLASHCARD_LANGUAGES,
  type FlashcardLanguage,
} from "@dms/shared";
import { api } from "../api/client";

const RATE_KEY = "dms_tts_rate";
const LANG_KEY = "dms_tts_lang";

/** Browsers still expose Hebrew as legacy `iw` / `iw-IL` in places. */
const VOICE_LANG_ALIASES: Record<FlashcardLanguage, string[]> = {
  "en-US": ["en-US", "en"],
  "es-ES": ["es-ES", "es"],
  "fr-FR": ["fr-FR", "fr"],
  "de-DE": ["de-DE", "de"],
  "it-IT": ["it-IT", "it"],
  "pt-BR": ["pt-BR", "pt"],
  "zh-CN": ["zh-CN", "zh", "cmn-CN", "cmn"],
  "ja-JP": ["ja-JP", "ja"],
  "ko-KR": ["ko-KR", "ko"],
  "ar-SA": ["ar-SA", "ar", "ar-XA"],
  "he-IL": ["he-IL", "he", "iw-IL", "iw"],
  "hi-IN": ["hi-IN", "hi"],
  "ru-RU": ["ru-RU", "ru"],
};

export function getStoredTtsRate(): number {
  const raw = localStorage.getItem(RATE_KEY);
  const n = raw ? Number(raw) : 1;
  return Number.isFinite(n) && n >= 0.5 && n <= 2 ? n : 1;
}

export function setStoredTtsRate(rate: number) {
  localStorage.setItem(RATE_KEY, String(rate));
  window.dispatchEvent(
    new CustomEvent("dms-tts-pref", { detail: { ttsRate: rate } }),
  );
}

export function getStoredTtsLanguage(): FlashcardLanguage | null {
  const raw = localStorage.getItem(LANG_KEY);
  if (!raw) return null;
  return FLASHCARD_LANGUAGES.some((l) => l.id === raw)
    ? (raw as FlashcardLanguage)
    : null;
}

export function setStoredTtsLanguage(lang: FlashcardLanguage) {
  localStorage.setItem(LANG_KEY, lang);
  window.dispatchEvent(
    new CustomEvent("dms-tts-pref", { detail: { ttsLang: lang } }),
  );
}

function normalizeVoiceLang(lang: string): string {
  return lang.trim().toLowerCase().replace(/_/g, "-");
}

function voiceMatchesLanguage(
  voiceLang: string,
  language: FlashcardLanguage,
): boolean {
  const v = normalizeVoiceLang(voiceLang);
  return VOICE_LANG_ALIASES[language].some((alias) => {
    const a = normalizeVoiceLang(alias);
    return v === a || v.startsWith(`${a}-`);
  });
}

function pickVoice(
  voices: SpeechSynthesisVoice[],
  language: FlashcardLanguage,
): SpeechSynthesisVoice | undefined {
  return (
    voices.find((voice) => voiceMatchesLanguage(voice.lang, language)) ??
    voices.find((voice) =>
      normalizeVoiceLang(voice.lang).startsWith(
        normalizeVoiceLang(language).slice(0, 2),
      ),
    )
  );
}

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    return Promise.resolve([]);
  }
  const ready = window.speechSynthesis.getVoices();
  if (ready.length > 0) return Promise.resolve(ready);
  return new Promise((resolve) => {
    const done = () => {
      window.speechSynthesis.removeEventListener("voiceschanged", done);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener("voiceschanged", done);
    // Chromium sometimes never fires voiceschanged if the list is empty.
    window.setTimeout(done, 250);
  });
}

async function speakWithWebSpeech(
  text: string,
  language: FlashcardLanguage,
  rate: number,
): Promise<void> {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    throw new Error("Speech synthesis not available");
  }
  window.speechSynthesis.cancel();
  const voices = await loadVoices();
  const match = pickVoice(voices, language);
  const u = new SpeechSynthesisUtterance(text);
  // Prefer the concrete voice locale (he vs iw) when we found one.
  u.lang = match?.lang || language;
  u.rate = rate;
  if (match) u.voice = match;
  window.speechSynthesis.speak(u);
}

/** Prefer Google TTS when configured; otherwise Web Speech API. */
export async function speakText(
  text: string,
  opts?: {
    language?: FlashcardLanguage | null;
    rate?: number;
    preferDetect?: boolean;
  },
): Promise<"google" | "webspeech"> {
  const trimmed = text.trim();
  if (!trimmed) return "webspeech";

  const rate = opts?.rate ?? getStoredTtsRate();
  const detected = detectFlashcardLanguage(trimmed);
  const language =
    opts?.language ??
    getStoredTtsLanguage() ??
    (opts?.preferDetect !== false ? detected : "en-US");

  try {
    const res = await api.flashcards.tts({ text: trimmed, language, rate });
    const bin = atob(res.audioContent);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: res.mimeType });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.playbackRate = rate;
    await audio.play();
    audio.onended = () => URL.revokeObjectURL(url);
    return "google";
  } catch {
    await speakWithWebSpeech(trimmed, language, rate);
    return "webspeech";
  }
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}
