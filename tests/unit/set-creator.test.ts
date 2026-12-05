import { describe, expect, it } from 'vitest';
import { targetEnergy } from '../../src/core/set-creator/energy-curve';
import { buildSequence } from '../../src/core/set-creator/sequence';
import { buildSetView } from '../../src/core/set-creator/set-view';
import { keyMatch, scoreTransition, tempoMatch } from '../../src/core/set-creator/transition';
import type { SetTrack, Track } from '../../src/shared/types/api';
import { setSettingsSchema, type SetSettings } from '../../src/shared/validation/schemas';

const defaults = setSettingsSchema.parse({});
const settings = (patch: Partial<SetSettings> = {}): SetSettings => ({ ...defaults, ...patch });

let nextId = 1;
const track = (bpm: number, key: string, energy: number, danceability = 7, artist = `Artist ${nextId}`): SetTrack => {
  const id = nextId++;
  return { id, title: `Track ${id}`, artist, bpm, key, energy, danceability, durationSec: 300 };
};

/** A coherent house library around 122-126 BPM in neighbouring keys, energies 3-9. */
function houseLibrary(): SetTrack[] {
  const keys = ['Am', 'Em', 'Bm', 'C', 'G', 'Dm', 'F', 'Am', 'Em', 'Bm', 'G', 'D'];
  return keys.map((key, i) => track(122 + (i % 5), key, 3 + ((i * 5) % 7)));
}

describe('transition rules', () => {
  it('scores keys by the Camelot wheel', () => {
    expect(keyMatch('Am', 'Am').score).toBe(1);
    expect(keyMatch('Am', 'Em').score).toBeGreaterThan(0.85); // neighbours
    expect(keyMatch('Am', 'C').note).toMatch(/Relative major/);
    expect(keyMatch('Am', 'F#').score).toBeLessThan(0.2); // clash
  });

  it('recognises half and double time', () => {
    expect(tempoMatch(74, 148)).toEqual({ pct: expect.closeTo(0, 5), kind: 'double' });
    expect(tempoMatch(140, 70).kind).toBe('half');
    expect(tempoMatch(124, 126).pct).toBeCloseTo(0.016, 3);
  });

  it('explains each transition and is stricter in strict mode', () => {
    const a = track(124, 'Am', 5);
    const clash = track(124, 'F#', 6, 5);
    const t = scoreTransition(a, clash, settings());
    expect(t.notes.join(' ')).toMatch(/Tempos match.*Keys clash.*Energy lift 5 → 6/);
    expect(scoreTransition(a, clash, settings({ harmonic: 'strict' })).score).toBeLessThan(scoreTransition(a, clash, settings({ harmonic: 'relaxed' })).score);
  });

  it('lets a percussive blend through in flexible mode but not in strict', () => {
    const a = track(126, 'Am', 7, 9);
    const b = track(126, 'F#', 7, 9);
    expect(scoreTransition(a, b, settings()).notes.join(' ')).toMatch(/blend on the drums/);
    expect(scoreTransition(a, b, settings({ harmonic: 'strict' })).notes.join(' ')).not.toMatch(/drums/);
  });
});

describe('energy shapes', () => {
  it('builds low to high, peaks in waves, and stays high', () => {
    expect(targetEnergy('build', 0)).toBeLessThan(0.3);
    expect(targetEnergy('build', 0.9)).toBeGreaterThan(0.8);
    const waves = Array.from({ length: 21 }, (_, i) => targetEnergy('waves', i / 20));
    const peaks = waves.filter((v, i) => i > 0 && i < 20 && v > waves[i - 1]! && v >= waves[i + 1]!);
    expect(peaks.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...Array.from({ length: 11 }, (_, i) => targetEnergy('high', i / 10)))).toBeGreaterThan(0.5);
  });
});

describe('set sequencing', () => {
  it('leaves out tracks that only fit with rough transitions', () => {
    const lib = houseLibrary();
    const outlier = track(172, 'F#', 2, 3); // drum and bass tempo, clashing key, quiet
    const set = buildSequence({ pool: [...lib, outlier], settings: settings({ duration: 'all' }), locks: new Map() });
    expect(set.length).toBeGreaterThanOrEqual(8);
    expect(set.map((t) => t.id)).not.toContain(outlier.id);
  });

  it('is deterministic and never repeats a track', () => {
    const lib = houseLibrary();
    const a = buildSequence({ pool: lib, settings: settings(), locks: new Map() }).map((t) => t.id);
    const b = buildSequence({ pool: [...lib].reverse(), settings: settings(), locks: new Map() }).map((t) => t.id);
    expect(new Set(a).size).toBe(a.length);
    expect(a).toEqual(buildSequence({ pool: lib, settings: settings(), locks: new Map() }).map((t) => t.id));
    expect(b.length).toBe(a.length);
  });

  it('keeps locked tracks in place and starts with the chosen first track', () => {
    const lib = houseLibrary();
    const locks = new Map([
      [0, lib[5]!.id],
      [3, lib[0]!.id],
    ]);
    const set = buildSequence({ pool: lib, settings: settings({ duration: 'all' }), locks });
    expect(set[0]!.id).toBe(lib[5]!.id);
    expect(set[3]!.id).toBe(lib[0]!.id);
  });

  it('aims for the target duration without padding', () => {
    const lib = houseLibrary(); // 12 x 5 min
    const short = buildSequence({ pool: lib, settings: settings({ duration: '30' }), locks: new Map() });
    expect(short.length).toBeGreaterThanOrEqual(5);
    expect(short.length).toBeLessThanOrEqual(8);
  });

  it('opens low and ends high-ish for a gradual build', () => {
    const lib = houseLibrary();
    const set = buildSequence({ pool: lib, settings: settings({ energy: 'build', duration: 'all' }), locks: new Map() });
    const half = Math.floor(set.length / 2);
    const avg = (xs: SetTrack[]) => xs.reduce((s, t) => s + t.energy, 0) / xs.length;
    expect(avg(set.slice(0, half))).toBeLessThan(avg(set.slice(half)));
  });

  it('avoids the same artist back to back', () => {
    const lib = houseLibrary().map((t, i) => ({ ...t, artist: i < 4 ? 'Same Artist' : t.artist }));
    const set = buildSequence({ pool: lib, settings: settings({ duration: 'all' }), locks: new Map() });
    for (let i = 1; i < set.length; i++) expect(set[i]!.artist === 'Same Artist' && set[i - 1]!.artist === 'Same Artist').toBe(false);
  });
});

describe('set view', () => {
  const asTrack = (t: SetTrack, analyzed = true): Track =>
    ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      durationMs: t.durationSec * 1000,
      download: { status: 'done', filePath: `/m/${t.id}.mp3` },
      analysis: analyzed ? { status: 'done', result: { bpm: t.bpm, key: t.key, energy: t.energy, danceability: t.danceability, durationSec: t.durationSec } } : null,
    }) as unknown as Track;

  it('drops tracks that are no longer usable, scores transitions and summarizes', () => {
    const lib = houseLibrary().slice(0, 6);
    const tracks = [...lib.map((t) => asTrack(t)), asTrack(track(120, 'Am', 5), false)];
    const view = buildSetView({ settings: settings(), entries: lib.slice(0, 4).map((t) => ({ trackId: t.id, locked: false })), removed: [lib[5]!.id] }, defaults, tracks);
    expect(view.items).toHaveLength(4);
    expect(view.items[0]!.transition).toBeNull();
    expect(view.items[1]!.transition!.notes.length).toBeGreaterThan(0);
    expect(view.items[0]!.role).toBe('Opener');
    expect(view.items[3]!.role).toBe('Closer');
    expect(view.incomplete).toBe(1);
    expect(view.removed.map((t) => t.id)).toEqual([lib[5]!.id]);
    expect(view.summary).toMatch(/4 tracks, about 19 min\. 1 track left out/);
  });
});
