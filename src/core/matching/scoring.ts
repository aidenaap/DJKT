import { normalizeCandidate, normalizeQuery } from './candidate-normalizer';
import { foldForCompare, similarity } from './text';
import { VERSION_LABELS, VERSION_SEVERITY, type VersionTag } from './version-detection';
import type { ScoreReason } from '../../shared/types/api';
import type { MatchQuery, ProviderCandidate, ScoredCandidate } from './types';

/** Spec section 3.4 starting weights. Tune with real playlists. */
export const WEIGHTS = { title: 30, artist: 25, featured: 10, duration: 15, album: 10, version: 10 } as const;
const PENALTY = { strong: 25, medium: 10, soft: 0 } as const;
const MAX_PENALTY = 40;
const ISRC_BONUS = 10;
/** Below this the best candidate is not plausible, so the track is reported as not found. */
export const MIN_PLAUSIBLE_SCORE = 40;
/** Title and artist must both be at least this similar, or neutral points elsewhere could carry a wrong song. */
const MIN_PLAUSIBLE_SIMILARITY = 0.6;

const reason = (points: number, max: number, label: string): ScoreReason => ({
  kind: points >= max ? 'match' : points > 0 ? 'partial' : 'miss',
  label,
  points,
});

const names = (tags: VersionTag[]) => tags.map((t) => VERSION_LABELS[t]).join(', ');

function durationReason(a: number | null, b: number | null): ScoreReason {
  const max = WEIGHTS.duration;
  if (a === null || b === null) return { kind: 'partial', label: 'Duration unknown', points: 7 };
  const diff = Math.abs(a - b) / 1000;
  const points = diff <= 2 ? max : diff <= 5 ? 12 : diff <= 10 ? 8 : diff <= 20 ? 4 : 0;
  return reason(points, max, diff <= 2 ? 'Duration matches' : `Duration differs by ${Math.round(diff)}s`);
}

export function scoreCandidate(query: MatchQuery, candidate: ProviderCandidate): ScoredCandidate {
  const q = normalizeQuery(query);
  const c = normalizeCandidate(candidate);
  const reasons: ScoreReason[] = [];

  const titleSim = similarity(q.core, c.core);
  const titlePoints = Math.round(WEIGHTS.title * titleSim ** 2);
  reasons.push(reason(titlePoints, WEIGHTS.title, titleSim === 1 ? 'Title matches' : titlePoints > 0 ? 'Title is similar' : 'Title differs'));

  const creditSim = similarity(q.fullArtist, c.fullArtist);
  const artistSim = Math.max(creditSim, similarity(q.primary, c.primary));
  const artistPoints = Math.round(WEIGHTS.artist * artistSim ** 2);
  reasons.push(reason(artistPoints, WEIGHTS.artist, artistSim === 1 ? 'Artist matches' : artistPoints > 0 ? 'Artist is similar' : 'Artist differs'));

  let featPoints: number;
  let featLabel: string;
  if (creditSim >= 0.95 || (q.featured.length === 0 && c.featured.length === 0)) {
    featPoints = WEIGHTS.featured;
    featLabel = q.featured.length ? 'Featured artists match' : 'No featured artists on either';
  } else if (q.featured.length === 0) {
    featPoints = 6;
    featLabel = 'Candidate credits extra artists';
  } else {
    const credit = foldForCompare(`${candidate.artist} ${candidate.title}`);
    const found = q.featured.filter((f) => credit.includes(foldForCompare(f)) || c.featured.some((n) => similarity(f, n) >= 0.85)).length;
    featPoints = Math.round((WEIGHTS.featured * found) / q.featured.length);
    featLabel = `${found} of ${q.featured.length} featured artists found`;
  }
  reasons.push(reason(featPoints, WEIGHTS.featured, featLabel));

  reasons.push(durationReason(query.durationMs, candidate.durationMs));

  if (!q.album || !c.album) {
    reasons.push({ kind: 'partial', label: q.album ? 'Candidate album unknown' : 'No album to compare', points: 5 });
  } else {
    const sim = similarity(q.album, c.album);
    const [a, b] = [foldForCompare(q.album), foldForCompare(c.album)];
    const points = sim >= 0.9 ? WEIGHTS.album : sim >= 0.6 || a.includes(b) || b.includes(a) ? 6 : 0;
    reasons.push(reason(points, WEIGHTS.album, points === WEIGHTS.album ? 'Album matches' : points ? 'Album is similar' : 'Different album or compilation'));
  }

  const missing = q.tags.filter((t) => !c.tags.includes(t));
  const extra = c.tags.filter((t) => !q.tags.includes(t));
  const conflicts = [...missing, ...extra];
  const hard = conflicts.filter((t) => VERSION_SEVERITY[t] !== 'soft');
  if (conflicts.length === 0) {
    reasons.push({ kind: 'match', label: q.tags.length ? `Same version (${names(q.tags)})` : 'Same version', points: WEIGHTS.version });
  } else if (hard.length === 0) {
    reasons.push({ kind: 'partial', label: 'Remaster difference only', points: 5 });
  } else {
    reasons.push({ kind: 'miss', label: 'Version differs', points: 0 });
  }
  let penalty = 0;
  for (const tag of hard) {
    const points = Math.min(PENALTY[VERSION_SEVERITY[tag]], MAX_PENALTY - penalty);
    penalty += points;
    const label = extra.includes(tag)
      ? `Candidate is ${VERSION_LABELS[tag].toLowerCase()}; playlist track is not`
      : `Playlist track is ${VERSION_LABELS[tag].toLowerCase()}; candidate is not`;
    reasons.push({ kind: 'penalty', label, points: -points });
  }

  if (query.isrc && candidate.isrcs.includes(query.isrc)) reasons.push({ kind: 'bonus', label: 'ISRC matches', points: ISRC_BONUS });

  const total = reasons.reduce((sum, r) => sum + r.points, 0);
  const plausible = titleSim >= MIN_PLAUSIBLE_SIMILARITY && artistSim >= MIN_PLAUSIBLE_SIMILARITY;
  return { ...candidate, score: Math.max(0, Math.min(100, total)), plausible, versionTags: c.tags, reasons };
}

export type AutoStatus = 'high' | 'review' | 'low' | 'needs-choice' | 'unavailable';

export interface Thresholds {
  high: number;
  review: number;
}

/** Two candidates are different recordings to a listener when their version or length clearly differs. */
function distinct(a: ScoredCandidate, b: ScoredCandidate): boolean {
  const tagsDiffer = a.versionTags.length !== b.versionTags.length || a.versionTags.some((t) => !b.versionTags.includes(t));
  const lengthDiffers = a.durationMs !== null && b.durationMs !== null && Math.abs(a.durationMs - b.durationMs) > 3000;
  return tagsDiffer || lengthDiffers;
}

/** ranked must come from rankCandidates. */
export function classify(ranked: ScoredCandidate[], t: Thresholds): AutoStatus {
  const [best, second] = ranked.filter((c) => c.plausible);
  if (!best || best.score < MIN_PLAUSIBLE_SCORE) return 'unavailable';
  if (second && best.score >= t.review && second.score >= t.review && best.score - second.score <= 3 && distinct(best, second)) {
    return 'needs-choice';
  }
  return best.score >= t.high ? 'high' : best.score >= t.review ? 'review' : 'low';
}

export function rankCandidates(query: MatchQuery, candidates: ProviderCandidate[]): ScoredCandidate[] {
  // Plausible candidates first, so the stored best match is never a different song with a higher score.
  return candidates.map((c) => scoreCandidate(query, c)).sort((a, b) => Number(b.plausible) - Number(a.plausible) || b.score - a.score);
}
