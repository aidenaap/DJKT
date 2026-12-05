import type { SetEdit, SetSettings } from '../../shared/validation/schemas';
import type { SetItem, SetRole, SetTrack, SetView, Track } from '../../shared/types/api';
import { scoreTransition } from './transition';

/** The values the set creator needs, or null when the track lacks audio or a complete analysis (it is not used). */
export function toSetTrack(t: Track): SetTrack | null {
  const r = t.analysis?.status === 'done' ? t.analysis.result : null;
  if (t.download?.status !== 'done' || !t.download.filePath || !r) return null;
  if (r.energy === undefined || r.danceability === undefined || !(r.bpm > 0) || !r.key) return null;
  const durationSec = r.durationSec > 0 ? r.durationSec : (t.durationMs ?? 0) / 1000;
  if (!(durationSec > 0)) return null;
  return { id: t.id, title: t.title, artist: t.artist, bpm: r.bpm, key: r.key, energy: r.energy, danceability: r.danceability, durationSec };
}

/** Where a track sits in the set's energy story, from its energy against its neighbours'. */
function role(items: SetTrack[], i: number): SetRole {
  if (i === 0) return 'Opener';
  if (i === items.length - 1) return 'Closer';
  const [prev, cur, next] = [items[i - 1]!.energy, items[i]!.energy, items[i + 1]!.energy];
  const top = Math.max(...items.map((t) => t.energy));
  if (cur >= prev && cur >= next && cur >= top - 1) return 'Peak';
  if (cur <= prev - 2 || (cur < prev && next > cur)) return 'Cooldown';
  if (cur > prev) return 'Build';
  return 'Groove';
}

const minutes = (sec: number) => Math.round(sec / 60);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The saved set against today's tracks: entries whose track is no longer usable drop out, transitions and roles are
 * scored fresh, and a one-line summary says what was left out and why.
 */
export function buildSetView(saved: Omit<SetEdit, 'projectId'> | null, defaults: SetSettings, tracks: Track[]): SetView {
  const usable = tracks.map(toSetTrack).filter((t): t is SetTrack => t !== null);
  const byId = new Map(usable.map((t) => [t.id, t]));
  const settings = saved?.settings ?? defaults;
  const entries = (saved?.entries ?? []).filter((e) => byId.has(e.trackId));
  const removedIds = new Set(saved?.removed ?? []);
  const removed = usable.filter((t) => removedIds.has(t.id));
  const ordered = entries.map((e) => byId.get(e.trackId)!);
  const items: SetItem[] = ordered.map((track, i) => ({
    track,
    locked: entries[i]!.locked,
    role: role(ordered, i),
    transition: i === 0 ? null : scoreTransition(ordered[i - 1]!, track, settings),
  }));
  const durationSec = ordered.reduce((s, t, i) => s + t.durationSec - (i === 0 ? 0 : 30), 0);
  return { settings, items, removed, usable, incomplete: tracks.length - usable.length, durationSec, summary: summarize(items.length, durationSec, usable.length - removed.length, settings) };
}

function summarize(count: number, sec: number, available: number, settings: SetSettings): string | null {
  if (count === 0) return null;
  const parts = [`${plural(count, 'track')}, about ${minutes(sec)} min.`];
  const left = available - count;
  if (left > 0) parts.push(`${plural(left, 'track')} left out because ${left === 1 ? 'it' : 'they'} did not fit the flow.`);
  if (settings.duration !== 'all' && sec < Number(settings.duration) * 60 * 0.9) {
    parts.push(`Shorter than the ${settings.duration}-minute target: more tracks would have meant rough transitions.`);
  }
  return parts.join(' ');
}
