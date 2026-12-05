import { MIN_SET_TRACKS } from '../../shared/constants/limits';
import type { SetSettings } from '../../shared/validation/schemas';
import type { SetTrack } from '../../shared/types/api';
import { targetEnergy } from './energy-curve';
import { KEEP_THRESHOLD, scoreTransition } from './transition';

export interface SequenceRequest {
  pool: SetTrack[];
  settings: SetSettings;
  /** Position -> track id: tracks the user locked in place (and the chosen first track at 0). */
  locks: Map<number, number>;
}

/** Seconds a track adds to the set once mixed: the overlap with the next track is shared. */
const MIX_OVERLAP_SEC = 30;
const playSec = (t: SetTrack) => Math.max(45, t.durationSec - MIX_OVERLAP_SEC);
const MIN_TRACKS = MIN_SET_TRACKS;

// Weights of the set score. A track joins the set only when its transition plus how well it fits the energy curve
// beats KEEP_THRESHOLD; a small bonus for filling time never outweighs a rough transition.
const CURVE_WEIGHT = 0.35;
const CLOSER_WEIGHT = 0.3;
const FILL_BONUS = 0.06;
// More than any one track can add, so the set never runs well past the target.
const OVER_TIME_PENALTY = 1.2;
const BACK_TO_BACK_ARTIST_PENALTY = 1;
const SAME_ARTIST_PENALTY = 0.3;
const SAME_KEY_RUN_PENALTY = 0.1;
const FLAT_RUN_PENALTY = 0.1;

interface State {
  seq: number[];
  used: Uint8Array;
  sec: number;
  score: number;
  hash: number;
}

/**
 * Builds the set as a whole with a beam search: many partial sets grow side by side, each scored on every transition
 * so far, its fit to the chosen energy shape, variety and length, and only the best few dozen are kept at each step.
 * A greedy pick of the best next track would paint itself into a corner; this does not. Tracks that would only fit
 * with rough transitions are left out, so the set can end short of the target duration.
 */
export function buildSequence({ pool, settings, locks }: SequenceRequest): SetTrack[] {
  const n = pool.length;
  if (n === 0) return [];
  const index = new Map(pool.map((t, i) => [t.id, i]));
  const lockAt = new Map<number, number>();
  for (const [pos, id] of [...locks].sort((a, b) => a[0] - b[0])) {
    const i = index.get(id);
    if (i !== undefined && ![...lockAt.values()].includes(i)) lockAt.set(Math.min(pos, n - 1), i);
  }
  // Locked positions past the end of a small pool move up, keeping their order.
  const lockPositions = [...lockAt.keys()].sort((a, b) => a - b);
  const locked = new Set(lockAt.values());
  const lastLock = lockPositions.length ? lockPositions[lockPositions.length - 1]! : -1;

  const targetSec = settings.duration === 'all' ? null : Number(settings.duration) * 60;
  const meanPlay = pool.reduce((s, t) => s + playSec(t), 0) / n;
  const expected = Math.max(MIN_TRACKS, Math.min(n, targetSec === null ? n : Math.round(targetSec / meanPlay)));
  const position = (k: number) => (expected <= 1 ? 0 : Math.min(1, k / (expected - 1)));

  // Energy relative to this library, so a library of only intense tracks still gets its own build and cooldowns.
  const energies = pool.map((t) => t.energy);
  const lo = Math.min(...energies);
  const span = Math.max(...energies) - lo;
  const level = pool.map((t) => (span === 0 ? 0.5 : (t.energy - lo) / span));
  const fit = (i: number, t: number) => 1 - 2 * Math.abs(level[i]! - targetEnergy(settings.energy, t));

  const pair = Array.from({ length: n }, () => new Float32Array(n));
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b) pair[a]![b] = scoreTransition(pool[a]!, pool[b]!, settings).score;
  const keep = KEEP_THRESHOLD[settings.harmonic];
  // Deterministic per-track hash values, for spotting partial sets that used the same tracks and end the same way.
  const salt = pool.map((_, i) => Math.imul(i + 1, 2654435761) >>> 0);

  function gain(s: State, j: number): number {
    const k = s.seq.length;
    let g = CURVE_WEIGHT * fit(j, position(k));
    if (k > 0) {
      const prev = s.seq[k - 1]!;
      g += pair[prev]![j]! - keep;
      const artist = pool[j]!.artist.toLowerCase();
      if (pool[prev]!.artist.toLowerCase() === artist) g -= BACK_TO_BACK_ARTIST_PENALTY;
      else if (s.seq.slice(-3).some((i) => pool[i]!.artist.toLowerCase() === artist)) g -= SAME_ARTIST_PENALTY;
      if (k >= 2 && pool[s.seq[k - 2]!]!.key === pool[prev]!.key && pool[prev]!.key === pool[j]!.key) g -= SAME_KEY_RUN_PENALTY;
      if (k >= 3 && s.seq.slice(-3).every((i) => pool[i]!.energy === pool[j]!.energy)) g -= FLAT_RUN_PENALTY;
    }
    if (targetSec === null) g += FILL_BONUS;
    else if (s.sec < targetSec) g += FILL_BONUS;
    else if (s.sec + playSec(pool[j]!) > targetSec * 1.08) g -= OVER_TIME_PENALTY;
    return g;
  }
  const closing = (s: State) => CLOSER_WEIGHT * fit(s.seq[s.seq.length - 1]!, 1);
  const canEnd = (s: State) => s.seq.length >= Math.min(MIN_TRACKS, n) && s.seq.length > lastLock;

  const width = n > 400 ? 12 : n > 150 ? 24 : 48;
  let beam: State[] = [{ seq: [], used: new Uint8Array(n), sec: 0, score: 0, hash: 0 }];
  let best: State | null = null;
  let bestFinal = -Infinity;

  for (let k = 0; k < n && beam.length; k++) {
    const next = new Map<string, State>();
    for (const s of beam) {
      const forced = lockAt.get(k);
      const options = forced !== undefined ? [forced] : pool.map((_, j) => j).filter((j) => !s.used[j] && !locked.has(j));
      for (const j of options) {
        const score = s.score + gain(s, j);
        const hash = (s.hash ^ salt[j]!) >>> 0;
        const id = `${hash}:${j}`;
        const existing = next.get(id);
        if (existing && existing.score >= score) continue;
        const used = s.used.slice();
        used[j] = 1;
        next.set(id, { seq: [...s.seq, j], used, sec: s.sec + playSec(pool[j]!), score, hash });
      }
    }
    // Ties break on the order of track ids, so the result never depends on map order.
    beam = [...next.values()].sort((a, b) => b.score - a.score || compareSeq(a.seq, b.seq)).slice(0, width);
    for (const s of beam) {
      if (!canEnd(s)) continue;
      const final = s.score + closing(s);
      if (final > bestFinal) [best, bestFinal] = [s, final];
    }
    // Stop once every partial set is well past the target: longer ones only lose score.
    if (targetSec !== null && beam.every((s) => s.sec > targetSec * 1.25) && k > lastLock) break;
  }
  return (best?.seq ?? []).map((i) => pool[i]!);
}

function compareSeq(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return a.length - b.length;
}
