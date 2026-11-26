/** Comparison form only: lowercase, accents and punctuation removed, "&" read as "and". Never stored or shown. */
export function foldForCompare(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/^the /, '')
    .trim();
}

function bigrams(text: string): Map<string, number> {
  const grams = new Map<string, number>();
  const s = text.replace(/ /g, '');
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  return grams;
}

/** Dice similarity of character bigrams on folded text, 0..1. Handles small spelling and punctuation differences. */
export function similarity(a: string, b: string): number {
  const x = foldForCompare(a);
  const y = foldForCompare(b);
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const gx = bigrams(x);
  const gy = bigrams(y);
  let overlap = 0;
  for (const [g, n] of gx) overlap += Math.min(n, gy.get(g) ?? 0);
  const total = [...gx.values(), ...gy.values()].reduce((s, n) => s + n, 0);
  return (2 * overlap) / total;
}

const FEATURE_SPLIT = /\s+(?:feat\.?|ft\.?|featuring|with)\s+/i;
const LIST_SPLIT = /\s*(?:,|;|\s&\s|\s+x\s+|\s\/\s)\s*/i;

/**
 * Splits a credit such as "A, B feat. C" into names. Joined names ("Simon & Garfunkel") are split too,
 * so scoring always compares the full credit first and only falls back to the pieces.
 */
export function splitArtists(credit: string): string[] {
  return credit
    .split(FEATURE_SPLIT)
    .flatMap((part) => part.split(LIST_SPLIT))
    .map((name) => name.trim())
    .filter(Boolean);
}
