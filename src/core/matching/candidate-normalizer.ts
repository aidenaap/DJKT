import { splitArtists } from './text';
import { splitTitle, type VersionTag } from './version-detection';
import type { MatchQuery, ProviderCandidate } from './types';

/** Both sides of a comparison in the same shape. Original strings are kept elsewhere; this is for scoring only. */
export interface Comparable {
  core: string;
  tags: VersionTag[];
  fullArtist: string;
  primary: string;
  /** Everyone credited after the primary artist, plus "feat." names found in the title. */
  featured: string[];
  album: string | null;
}

export function normalizeQuery(q: MatchQuery): Comparable {
  const title = splitTitle(q.title);
  const artists = splitArtists(q.artist);
  return {
    core: title.core,
    tags: title.tags,
    fullArtist: q.artist,
    primary: artists[0] ?? q.artist,
    featured: [...artists.slice(1), ...title.featured.flatMap(splitArtists)],
    album: q.album,
  };
}

export function normalizeCandidate(c: ProviderCandidate): Comparable {
  const title = splitTitle(c.title, c.versionHints);
  const artists = c.artists.length > 0 ? c.artists : splitArtists(c.artist);
  return {
    core: title.core,
    tags: title.tags,
    fullArtist: c.artist,
    primary: artists[0] ?? c.artist,
    featured: [...artists.slice(1), ...title.featured.flatMap(splitArtists)],
    album: c.album,
  };
}
