export interface WordMatchToken {
  word: string;
  matched: boolean;
}

export interface WordMatchResult {
  accuracyPercent: number;
  matchedCount: number;
  totalWords: number;
  tokens: WordMatchToken[];
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s']/g, "")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Membandingkan kalimat target dengan transkrip Web Speech API secara lokal (100% gratis).
 */
export function evaluateWordMatch(targetSentence: string, spokenText: string): WordMatchResult {
  const targetRaw = targetSentence.trim().split(/\s+/).filter(Boolean);
  const spokenSet = new Set(normalizeWords(spokenText));

  const tokens: WordMatchToken[] = targetRaw.map((raw) => {
    const clean = raw.toLowerCase().replace(/[^\w']/g, "");
    return {
      word: raw,
      matched: Boolean(clean && spokenSet.has(clean)),
    };
  });

  const matchedCount = tokens.filter((t) => t.matched).length;
  const totalWords = tokens.length;
  const accuracyPercent = totalWords > 0 ? Math.round((matchedCount / totalWords) * 100) : 0;

  return {
    accuracyPercent,
    matchedCount,
    totalWords,
    tokens,
  };
}
