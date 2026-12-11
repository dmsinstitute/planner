import {
  getAacPack,
  type AacLocale,
  type ScoredWord,
} from "./aacLexicon";

export type PredictedWord = {
  word: string;
  /** Raw model score before softmax */
  score: number;
  /** Probability among returned candidates (sums ≈ 1) */
  p: number;
};

export function tokenizeSentence(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, ""))
    .filter(Boolean);
}

function mergeScores(
  into: Map<string, number>,
  words: ScoredWord[],
  weight: number,
  unigrams: Record<string, number>,
) {
  for (const { word, score } of words) {
    const prior = unigrams[word.toLowerCase()] ?? 1;
    into.set(word, (into.get(word) ?? 0) + score * weight + prior * 0.05);
  }
}

/** Softmax over scores; temperature > 1 flattens the distribution. */
export function softmaxScores(
  ranked: { word: string; score: number }[],
  temperature = 2.2,
): PredictedWord[] {
  if (ranked.length === 0) return [];
  const t = Math.max(0.4, temperature);
  const max = Math.max(...ranked.map((r) => r.score));
  const exps = ranked.map((r) => Math.exp((r.score - max) / t));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return ranked.map((r, i) => ({
    word: r.word,
    score: r.score,
    p: exps[i]! / sum,
  }));
}

/**
 * Predict likely next words given completed tokens and an optional typing prefix.
 * Results are sorted by descending probability.
 */
export function predictNext(
  tokens: string[],
  opts?: { limit?: number; prefix?: string; locale?: AacLocale; temperature?: number },
): PredictedWord[] {
  const limit = opts?.limit ?? 24;
  const prefix = (opts?.prefix ?? "").trim().toLowerCase();
  const pack = getAacPack(opts?.locale ?? "en");
  const { starters, unigrams, bigrams, trigrams } = pack;
  const scores = new Map<string, number>();

  if (tokens.length === 0) {
    for (const w of starters) {
      const prior = unigrams[w.toLowerCase()] ?? 10;
      scores.set(w, prior);
    }
  } else {
    const last = tokens[tokens.length - 1]!.toLowerCase();
    const prev =
      tokens.length >= 2 ? tokens[tokens.length - 2]!.toLowerCase() : null;

    if (prev) {
      const tri = trigrams[`${prev} ${last}`];
      if (tri) mergeScores(scores, tri, 3, unigrams);
    }
    const bi = bigrams[last];
    if (bi) mergeScores(scores, bi, 2, unigrams);

    for (const w of starters.slice(0, 12)) {
      const prior = unigrams[w.toLowerCase()] ?? 5;
      scores.set(w, (scores.get(w) ?? 0) + prior * 0.15);
    }
    for (const [w, prior] of Object.entries(unigrams)) {
      if (prior < 12) continue;
      const existingKey = [...scores.keys()].find(
        (k) => k.toLowerCase() === w,
      );
      if (!existingKey) {
        const display =
          w === "i" ? "I" : pack.id === "en" ? w : w;
        scores.set(display, prior * 0.2);
      }
    }
  }

  let ranked = [...scores.entries()]
    .map(([word, score]) => ({ word, score }))
    .sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));

  if (prefix) {
    ranked = ranked.filter((r) => r.word.toLowerCase().startsWith(prefix));
    for (const [w, prior] of Object.entries(unigrams)) {
      if (!w.startsWith(prefix)) continue;
      if (ranked.some((r) => r.word.toLowerCase() === w)) continue;
      ranked.push({ word: w, score: prior });
    }
    ranked.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));
  }

  const capped: { word: string; score: number }[] = [];
  const seen = new Set<string>();
  for (const row of ranked) {
    const key = row.word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    capped.push(row);
    if (capped.length >= limit) break;
  }

  return softmaxScores(capped, opts?.temperature ?? 2.2);
}

export function sentenceFromTokens(tokens: string[]): string {
  return tokens.join(" ").replace(/\s+/g, " ").trim();
}
