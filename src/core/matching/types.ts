import type { ScoreReason } from '../../shared/types/api';
import type { VersionTag } from './version-detection';

/** What every search provider returns: candidate metadata only, never audio. */
export interface ProviderCandidate {
  provider: string;
  providerItemId: string;
  title: string;
  /** Full credit as the source shows it, e.g. "A feat. B". */
  artist: string;
  /** Credited names in order; the first is the primary artist. */
  artists: string[];
  album: string | null;
  durationMs: number | null;
  releaseYear: number | null;
  isrcs: string[];
  /** Source notes such as "live, 2004-07-10" or a release type. Read for version terms. */
  versionHints: string | null;
  sourceUrl: string;
}

/** The playlist track as the matcher sees it. */
export interface MatchQuery {
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  isrc: string | null;
}

export interface ScoredCandidate extends ProviderCandidate {
  score: number;
  /** Title and artist are close enough for this to be the same song in some version. */
  plausible: boolean;
  versionTags: VersionTag[];
  reasons: ScoreReason[];
}
