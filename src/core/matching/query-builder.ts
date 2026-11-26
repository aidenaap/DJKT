import { splitArtists } from './text';
import { splitTitle } from './version-detection';
import type { MatchQuery } from './types';

export type SearchRequest =
  | { kind: 'isrc'; isrc: string; albumHint: string | null }
  | { kind: 'recording'; title: string; artist: string; exact: boolean; albumHint: string | null };

/**
 * A small, fixed set of variations, most precise first (spec 3.5). Searches use the core title so every version
 * of the song comes back; scoring, not the query, decides which version fits.
 */
export function buildSearches(q: MatchQuery): SearchRequest[] {
  const title = splitTitle(q.title).core;
  const artist = splitArtists(q.artist)[0] ?? q.artist;
  const albumHint = q.album;
  const searches: SearchRequest[] = [];
  if (q.isrc) searches.push({ kind: 'isrc', isrc: q.isrc, albumHint });
  searches.push({ kind: 'recording', title, artist, exact: true, albumHint });
  searches.push({ kind: 'recording', title, artist, exact: false, albumHint });
  return searches;
}
