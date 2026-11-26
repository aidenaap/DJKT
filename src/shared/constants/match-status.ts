import type { MatchStatus } from '../types/api';

export const MATCH_STATUS_LABELS: Record<MatchStatus, string> = {
  pending: 'Not matched yet',
  high: 'High confidence',
  review: 'Review recommended',
  'needs-choice': 'Needs your choice',
  low: 'Low confidence',
  unavailable: 'Not found',
  confirmed: 'Confirmed by you',
  failed: 'Search failed',
};

/** Order used by the status filter and the run summary. */
export const MATCH_STATUS_ORDER: MatchStatus[] = ['needs-choice', 'review', 'low', 'unavailable', 'failed', 'high', 'confirmed', 'pending'];
