import { KEYS } from '../../shared/constants/keys';
import type { SetSettings } from '../../shared/validation/schemas';
import type { SetTrack, SetTransition } from '../../shared/types/api';

/** Each part is scored 0-1; the weights depend on how strict the user wants key and tempo matching. */
interface Parts {
  tempo: number;
  key: number;
  energy: number;
  groove: number;
}

const KEY_WEIGHT = { strict: 0.38, flexible: 0.28, relaxed: 0.14 } as const;
const TEMPO_WEIGHT = { conservative: 0.32, adventurous: 0.24 } as const;
const CLASH_PENALTY = { strict: 0.25, flexible: 0.12, relaxed: 0 } as const;
const ENERGY_WEIGHT = 0.22;
const GROOVE_WEIGHT = 0.14;

/** Camelot position (1-12) and ring (A minor, B major); kept internal, the app shows key names only. */
function wheel(key: string): { n: number; ring: string } | null {
  const code = KEYS.find(([k]) => k === key)?.[1];
  return code ? { n: Number(code.slice(0, -1)), ring: code.slice(-1) } : null;
}

/** Steps around the wheel from a to b, -6..6. */
const steps = (a: number, b: number) => ((b - a + 18) % 12) - 6;

/** How well two keys mix (0-1) and why, following the Camelot rules DJs use. */
export function keyMatch(a: string, b: string): { score: number; note: string } {
  const x = wheel(a);
  const y = wheel(b);
  if (!x || !y) return { score: 0.4, note: `Key ${a} → ${b}` };
  const d = steps(x.n, y.n);
  const sameRing = x.ring === y.ring;
  if (d === 0 && sameRing) return { score: 1, note: `Same key (${a})` };
  if (d === 0) return { score: 0.85, note: `Relative ${y.ring === 'A' ? 'minor' : 'major'} (${a} → ${b})` };
  if (Math.abs(d) === 1 && sameRing) return { score: 0.9, note: `Neighbouring key (${a} → ${b})` };
  if (Math.abs(d) === 1) return { score: 0.5, note: `Diagonal key move (${a} → ${b})` };
  if (Math.abs(d) === 2 && sameRing) return { score: 0.55, note: `Two steps around the key wheel, ${d > 0 ? 'a lift' : 'a drop'} (${a} → ${b})` };
  if (d === -5 && sameRing) return { score: 0.45, note: `Semitone key lift (${a} → ${b})` };
  return { score: 0.1, note: `Keys clash (${a} → ${b})` };
}

/** Tempo change as a fraction, allowing half and double time. */
export function tempoMatch(a: number, b: number): { pct: number; kind: 'same' | 'half' | 'double' } {
  const options = [
    { kind: 'same' as const, r: Math.abs(Math.log(b / a)) },
    { kind: 'half' as const, r: Math.abs(Math.log((2 * b) / a)) },
    { kind: 'double' as const, r: Math.abs(Math.log(b / (2 * a))) },
  ];
  const best = options.reduce((m, o) => (o.r < m.r ? o : m));
  return { pct: Math.exp(best.r) - 1, kind: best.kind };
}

/** Linear between the (x, y) points; flat beyond the ends. */
function curve(x: number, points: [number, number][]): number {
  if (x <= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    const [x0, y0] = points[i - 1]!;
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points[points.length - 1]![1];
}

const TEMPO_CURVE = {
  conservative: [[0.02, 1], [0.04, 0.65], [0.08, 0.05], [0.12, 0]] as [number, number][],
  adventurous: [[0.03, 1], [0.08, 0.6], [0.16, 0.1], [0.25, 0]] as [number, number][],
};

/** Below this a transition costs the set more than the track adds, so the track is better left out. */
export const KEEP_THRESHOLD = { strict: 0.58, flexible: 0.55, relaxed: 0.5 } as const;

const round = (x: number) => Math.round(x);

/** Scores a -> b and explains it. Deterministic: the same tracks and settings always give the same result. */
export function scoreTransition(a: SetTrack, b: SetTrack, settings: Pick<SetSettings, 'harmonic' | 'bpm'>): SetTransition {
  const notes: string[] = [];
  const tempo = tempoMatch(a.bpm, b.bpm);
  let tempoScore = curve(tempo.pct, TEMPO_CURVE[settings.bpm]);
  if (tempo.kind !== 'same') tempoScore *= settings.bpm === 'conservative' ? 0.85 : 0.95;
  const apart = tempo.pct > 0.015 ? `, ${Math.round(tempo.pct * 100)}% apart` : '';
  if (tempo.kind === 'half') notes.push(`Half-time${apart} (${round(a.bpm)} → ${round(b.bpm)} BPM)`);
  else if (tempo.kind === 'double') notes.push(`Double-time${apart} (${round(a.bpm)} → ${round(b.bpm)} BPM)`);
  else if (tempo.pct <= 0.015) notes.push(`Tempos match (${round(a.bpm)} → ${round(b.bpm)} BPM)`);
  else notes.push(`${b.bpm > a.bpm ? '+' : '−'}${Math.round(tempo.pct * 100)}% tempo (${round(a.bpm)} → ${round(b.bpm)} BPM)`);

  const key = keyMatch(a.key, b.key);
  let keyScore = key.score;
  const percussive = key.score < 0.5 && tempoScore >= 0.9 && a.danceability >= 7 && b.danceability >= 7;
  if (percussive && settings.harmonic !== 'strict') {
    keyScore = settings.harmonic === 'flexible' ? 0.55 : 0.6;
    notes.push(`${key.note}, so blend on the drums: tempos lock and both are rhythm-led`);
  } else notes.push(key.note);

  const lift = b.energy - a.energy;
  const energyScore = curve(Math.abs(lift), [[1, 1], [2, 0.75], [3, 0.45], [4, 0.1]]);
  notes.push(lift === 0 ? `Holds energy at ${b.energy}` : lift > 0 ? `Energy lift ${a.energy} → ${b.energy}` : `Cooldown ${a.energy} → ${b.energy}`);

  const grooveScore = Math.max(0, 1 - Math.abs(b.danceability - a.danceability) / 6);
  if (Math.abs(b.danceability - a.danceability) >= 3) notes.push(`Groove changes (danceability ${a.danceability} → ${b.danceability})`);

  const parts: Parts = { tempo: tempoScore, key: keyScore, energy: energyScore, groove: grooveScore };
  const w = { tempo: TEMPO_WEIGHT[settings.bpm], key: KEY_WEIGHT[settings.harmonic], energy: ENERGY_WEIGHT, groove: GROOVE_WEIGHT };
  const total = w.tempo + w.key + w.energy + w.groove;
  let score = (parts.tempo * w.tempo + parts.key * w.key + parts.energy * w.energy + parts.groove * w.groove) / total;
  // Clashing keys and jarring tempo jumps cost extra, by how strict the user asked to be; percussive blends are spared.
  if (key.score < 0.5 && !(percussive && settings.harmonic !== 'strict')) score -= CLASH_PENALTY[settings.harmonic];
  if (tempoScore < 0.2) score -= settings.bpm === 'conservative' ? 0.2 : 0.1;
  // A drum blend over clashing keys works, but it is never as smooth as a harmonic mix.
  score = Math.max(0, Math.min(percussive && settings.harmonic !== 'strict' ? 0.72 : 1, score));
  const quality = score >= 0.8 ? 'smooth' : score >= 0.65 ? 'good' : score >= 0.5 ? 'bold' : 'rough';
  return { score: Math.round(score * 100) / 100, quality, notes };
}
