import { MAX_CANDIDATES_PER_TRACK } from '../../shared/constants/limits';
import type { SearchProvider } from '../providers/search/types';
import { buildSearches } from './query-builder';
import { classify, rankCandidates, type AutoStatus, type Thresholds } from './scoring';
import type { MatchQuery, ProviderCandidate, ScoredCandidate } from './types';

export interface TrackResult {
  status: AutoStatus;
  candidates: ScoredCandidate[];
}

/**
 * Runs the search variations in order and stops at the first high-confidence result.
 * Throws only when every variation failed (or the run was cancelled); otherwise the track gets a status.
 */
export async function matchTrack(query: MatchQuery, provider: SearchProvider, thresholds: Thresholds, signal: AbortSignal): Promise<TrackResult> {
  const found = new Map<string, ProviderCandidate>();
  let ranked: ScoredCandidate[] = [];
  let lastError: unknown = null;
  let succeeded = 0;

  for (const request of buildSearches(query)) {
    try {
      for (const c of await provider.search(request, signal)) found.set(c.providerItemId, c);
      succeeded++;
    } catch (error) {
      if (signal.aborted) throw error;
      lastError = error;
      continue;
    }
    ranked = rankCandidates(query, [...found.values()]);
    if (classify(ranked, thresholds) === 'high') break;
  }

  if (succeeded === 0) throw lastError;
  const top = ranked.slice(0, MAX_CANDIDATES_PER_TRACK);
  return { status: classify(top, thresholds), candidates: top };
}
