import { similarity } from '../../matching/text';
import type { SearchRequest } from '../../matching/query-builder';
import type { ProviderCandidate } from '../../matching/types';
import { createHttpClient } from './http';
import type { SearchProvider } from './types';

/**
 * MusicBrainz web service (https://musicbrainz.org/doc/MusicBrainz_API). Free, no API key, and its data is
 * openly licensed for this kind of lookup. Rules followed here: at most one request per second, and a
 * User-Agent naming the application.
 */
const BASE = 'https://musicbrainz.org/ws/2';
const RESULTS_PER_SEARCH = 15;

interface MbArtistCredit {
  name: string;
  joinphrase?: string;
}
interface MbRelease {
  title: string;
  status?: string;
  date?: string;
  'release-group'?: { 'primary-type'?: string | null; 'secondary-types'?: string[] };
}
export interface MbRecording {
  id: string;
  title: string;
  length?: number | null;
  video?: boolean | null;
  disambiguation?: string;
  'artist-credit'?: MbArtistCredit[];
  'first-release-date'?: string;
  releases?: MbRelease[];
  isrcs?: string[];
}

/** Lucene phrase: only quotes and backslashes need escaping inside "…". */
const phrase = (text: string) => `"${text.replace(/["\\]/g, '\\$&')}"`;
/** Lucene terms: escape every operator character. */
const terms = (text: string) => `(${text.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, '\\$&')})`;

export function toLuceneQuery(request: Extract<SearchRequest, { kind: 'recording' }>): string {
  const wrap = request.exact ? phrase : terms;
  return `recording:${wrap(request.title)} AND artist:${wrap(request.artist)}`;
}

/** The playlist's album when this recording appears on it; otherwise the earliest plain official album. */
function pickRelease(releases: MbRelease[], albumHint: string | null): MbRelease | null {
  if (releases.length === 0) return null;
  if (albumHint) {
    const best = releases.reduce((a, b) => (similarity(b.title, albumHint) > similarity(a.title, albumHint) ? b : a));
    if (similarity(best.title, albumHint) >= 0.6) return best;
  }
  const rank = (r: MbRelease) =>
    (r.status === 'Official' ? 0 : 2) + (r['release-group']?.['primary-type'] === 'Album' && !r['release-group']?.['secondary-types']?.length ? 0 : 1);
  return [...releases].sort((a, b) => rank(a) - rank(b) || (a.date ?? '9999').localeCompare(b.date ?? '9999'))[0]!;
}

export function toCandidate(rec: MbRecording, albumHint: string | null, knownIsrc: string | null = null): ProviderCandidate {
  const credits = rec['artist-credit'] ?? [];
  const release = pickRelease(rec.releases ?? [], albumHint);
  const secondary = release?.['release-group']?.['secondary-types'] ?? [];
  const hints = [rec.disambiguation, rec.video ? 'music video' : null, ...secondary.filter((t) => t === 'Live' || t === 'Demo')]
    .filter(Boolean)
    .join('; ');
  const year = Number(rec['first-release-date']?.slice(0, 4));
  return {
    provider: 'musicbrainz',
    providerItemId: rec.id,
    title: rec.title,
    artist: credits.map((c) => c.name + (c.joinphrase ?? '')).join('').trim(),
    artists: credits.map((c) => c.name),
    album: release?.title ?? null,
    durationMs: rec.length ?? null,
    releaseYear: Number.isInteger(year) && year > 0 ? year : null,
    isrcs: [...new Set([...(rec.isrcs ?? []), ...(knownIsrc ? [knownIsrc] : [])])],
    versionHints: hints || null,
    sourceUrl: `https://musicbrainz.org/recording/${encodeURIComponent(rec.id)}`,
  };
}

export interface MusicBrainzOptions {
  userAgent: string;
  timeoutMs: () => number;
  fetchImpl?: typeof fetch;
  /** Tests pass 0. */
  minIntervalMs?: number;
}

export function createMusicBrainzProvider({ userAgent, timeoutMs, fetchImpl, minIntervalMs = 1100 }: MusicBrainzOptions): SearchProvider {
  const getJson = createHttpClient({ userAgent, minIntervalMs, timeoutMs, maxRetries: 2, fetchImpl });
  return {
    id: 'musicbrainz',
    label: 'MusicBrainz',
    async search(request, signal) {
      if (request.kind === 'isrc') {
        const url = `${BASE}/isrc/${encodeURIComponent(request.isrc)}?inc=artist-credits+releases&fmt=json`;
        const body = await getJson<{ recordings?: MbRecording[] }>(url, signal);
        return (body?.recordings ?? []).map((r) => toCandidate(r, request.albumHint, request.isrc));
      }
      const url = `${BASE}/recording?query=${encodeURIComponent(toLuceneQuery(request))}&limit=${RESULTS_PER_SEARCH}&fmt=json`;
      const body = await getJson<{ recordings?: MbRecording[] }>(url, signal);
      return (body?.recordings ?? []).map((r) => toCandidate(r, request.albumHint));
    },
  };
}
