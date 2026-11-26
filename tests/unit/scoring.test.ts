import { describe, expect, it } from 'vitest';
import { classify, rankCandidates, scoreCandidate } from '../../src/core/matching/scoring';
import type { MatchQuery, ProviderCandidate } from '../../src/core/matching/types';

const query: MatchQuery = { title: 'Mr. Brightside', artist: 'The Killers', album: 'Hot Fuss', durationMs: 222_000, isrc: null };
const candidate = (patch: Partial<ProviderCandidate> = {}): ProviderCandidate => ({
  provider: 'test',
  providerItemId: patch.title ?? 'id',
  title: 'Mr. Brightside',
  artist: 'The Killers',
  artists: ['The Killers'],
  album: 'Hot Fuss',
  durationMs: 222_200,
  releaseYear: 2004,
  isrcs: [],
  versionHints: null,
  sourceUrl: 'https://example.org',
  ...patch,
});
const thresholds = { high: 90, review: 70 };

describe('scoreCandidate', () => {
  it('gives an exact studio match full marks with reasons', () => {
    const scored = scoreCandidate(query, candidate());
    expect(scored.score).toBe(100);
    expect(scored.reasons.map((r) => r.label)).toContain('Title matches');
  });

  it('strongly penalizes a live version when the studio version was requested', () => {
    const scored = scoreCandidate(query, candidate({ versionHints: 'live, 2009', durationMs: 236_000, album: 'Live From the Royal Albert Hall' }));
    expect(scored.score).toBeLessThan(70);
    expect(scored.reasons.some((r) => r.kind === 'penalty' && r.label.includes('live'))).toBe(true);
  });

  it('treats a remaster as a soft difference', () => {
    const scored = scoreCandidate({ ...query, title: 'Mr. Brightside - Remastered 2011' }, candidate());
    expect(scored.score).toBe(95);
  });

  it('does not match a radio edit to an extended version', () => {
    const scored = scoreCandidate({ ...query, title: 'Song (Radio Edit)' }, candidate({ title: 'Song (Extended Mix)' }));
    expect(scored.reasons.filter((r) => r.kind === 'penalty')).toHaveLength(2);
  });

  it('normalizes accents, punctuation and "&" before comparing', () => {
    const scored = scoreCandidate({ ...query, title: 'Beyonce & Friends', artist: 'Beyoncé' }, candidate({ title: 'Beyoncé and Friends', artist: 'Beyonce', artists: ['Beyonce'] }));
    expect(scored.reasons.slice(0, 2).map((r) => r.points)).toEqual([30, 25]);
  });

  it('checks featured artists from the credit or the title', () => {
    const q = { ...query, artist: 'Artist A, Artist B' };
    expect(scoreCandidate(q, candidate({ artist: 'Artist A feat. Artist B', artists: ['Artist A', 'Artist B'] })).reasons[2]!.points).toBe(10);
    expect(scoreCandidate(q, candidate({ artist: 'Artist A', artists: ['Artist A'] })).reasons[2]!.points).toBe(0);
  });

  it('adds an ISRC bonus without exceeding 100', () => {
    const scored = scoreCandidate({ ...query, isrc: 'GBFFP0300052' }, candidate({ isrcs: ['GBFFP0300052'] }));
    expect(scored.score).toBe(100);
    expect(scored.reasons.at(-1)).toEqual({ kind: 'bonus', label: 'ISRC matches', points: 10 });
  });
});

describe('classify', () => {
  it('labels by threshold', () => {
    expect(classify(rankCandidates(query, [candidate()]), thresholds)).toBe('high');
    expect(classify(rankCandidates(query, [candidate({ album: 'Other', durationMs: 240_000 })]), thresholds)).toBe('review');
    expect(classify(rankCandidates(query, [candidate({ title: 'Something Else Entirely', artist: 'Nobody', artists: ['Nobody'] })]), thresholds)).toBe('unavailable');
    expect(classify([], thresholds)).toBe('unavailable');
  });

  it('asks the user when two different versions score almost the same', () => {
    const ranked = rankCandidates({ ...query, album: null, durationMs: null }, [
      candidate({ providerItemId: 'a', durationMs: 200_000 }),
      candidate({ providerItemId: 'b', durationMs: 260_000 }),
    ]);
    expect(classify(ranked, thresholds)).toBe('needs-choice');
  });
});
