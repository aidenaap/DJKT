import type { SearchRequest } from '../../matching/query-builder';
import type { ProviderCandidate } from '../../matching/types';

/**
 * A permitted metadata/search source. Adapters return candidate metadata only; they never fetch or extract audio.
 * Each adapter owns its rate limits, retries and attribution rules.
 */
export interface SearchProvider {
  readonly id: string;
  /** Shown to the user, e.g. "MusicBrainz". */
  readonly label: string;
  search(request: SearchRequest, signal: AbortSignal): Promise<ProviderCandidate[]>;
}

/** A source failure after retries. The message is shown to the user. */
export class ProviderError extends Error {}
