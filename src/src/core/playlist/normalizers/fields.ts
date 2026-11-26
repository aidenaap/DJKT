/** Trims and collapses whitespace; returns null for empty values. Does not alter wording (version info stays intact). */
export function cleanText(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text === '' ? null : text;
}

/**
 * Parses "3:45", "1:02:03", or a number. Numbers are milliseconds when the source says so;
 * otherwise values above 36 000 are milliseconds (no track is 10 hours long) and smaller ones are seconds.
 */
export function parseDuration(value: unknown, isMilliseconds = false): number | null {
  const text = cleanText(value);
  if (text === null) return null;
  if (/^\d+(:\d{1,2}){1,2}$/.test(text)) {
    const seconds = text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
    return seconds * 1000;
  }
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(isMilliseconds || n > 36_000 ? n : n * 1000);
}

/** ISRCs are 12 characters (CC-XXX-YY-NNNNN); exports sometimes add hyphens or lowercase. */
export function parseIsrc(value: unknown): string | null {
  const text = cleanText(value)?.replace(/[-\s]/g, '').toUpperCase();
  return text && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(text) ? text : null;
}
