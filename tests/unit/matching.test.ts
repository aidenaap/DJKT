import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMatchRunner } from '../../src/core/matching/match-runner';
import type { ProviderCandidate } from '../../src/core/matching/types';
import type { SearchProvider } from '../../src/core/providers/search/types';
import { openDatabase, type Database } from '../../src/core/storage/database';
import { createMatchesRepository } from '../../src/core/storage/repositories/matches';
import { createProjectsRepository } from '../../src/core/storage/repositories/projects';
import { createTracksRepository } from '../../src/core/storage/repositories/tracks';
import type { MatchProgress } from '../../src/shared/types/api';

let db: Database;
afterEach(() => db?.close());

const candidate = (id: string, title: string, artist: string, durationMs = 200_000): ProviderCandidate => ({
  provider: 'fake',
  providerItemId: id,
  title,
  artist,
  artists: [artist],
  album: null,
  durationMs,
  releaseYear: null,
  isrcs: [],
  versionHints: null,
  sourceUrl: `https://example.org/${id}`,
});

function setup(search: SearchProvider['search']) {
  db = openDatabase(':memory:');
  const project = createProjectsRepository(db).create('P');
  const tracks = createTracksRepository(db);
  tracks.replaceForProject(project.id, 'csv', [
    { title: 'Found Song', artist: 'Band', album: null, durationMs: 200_000, isrc: null, sourceMetadata: {} },
    { title: 'Missing Song', artist: 'Nobody', album: null, durationMs: 180_000, isrc: null, sourceMetadata: {} },
  ]);
  const matches = createMatchesRepository(db, tracks);
  const events: MatchProgress[] = [];
  let finish: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const runner = createMatchRunner({
    matches,
    provider: { id: 'fake', label: 'Fake', search },
    thresholds: () => ({ high: 90, review: 70 }),
    onProgress: (p) => {
      events.push(p);
      if (p.state !== 'running') finish();
    },
  });
  return { projectId: project.id, tracks, matches, runner, events, finished };
}

const catalog: SearchProvider['search'] = async (request) =>
  request.kind === 'recording' && request.title === 'Found Song'
    ? [candidate('live', 'Found Song', 'Band', 230_000), candidate('studio', 'Found Song', 'Band')].map((c, i) => (i === 0 ? { ...c, versionHints: 'live' } : c))
    : [];

describe('match runner', () => {
  it('matches each track, keeps order, and marks tracks with no candidate unavailable', async () => {
    const s = setup(catalog);
    expect(s.runner.start({ projectId: s.projectId, scope: 'unmatched' })).toBe(2);
    await s.finished;
    const [found, missing] = s.tracks.listByProject(s.projectId);
    expect(found).toMatchObject({ matchStatus: 'high', bestCandidate: { title: 'Found Song', score: 95 } });
    expect(missing).toMatchObject({ matchStatus: 'unavailable', bestCandidate: null });
    expect(s.matches.listCandidates(found!.id).map((c) => [c.sourceUrl, c.selected])).toEqual([
      ['https://example.org/studio', true],
      ['https://example.org/live', false],
    ]);
    expect(s.events.at(-1)).toMatchObject({ state: 'finished', done: 2, total: 2 });
  });

  it('keeps manual decisions when matching runs again, and can undo them', async () => {
    const s = setup(catalog);
    s.runner.start({ projectId: s.projectId, scope: 'unmatched' });
    await s.finished;
    const [found, missing] = s.tracks.listByProject(s.projectId);
    const live = s.matches.listCandidates(found!.id).find((c) => c.sourceUrl.endsWith('live'))!;
    expect(s.matches.select(found!.id, live.id)).toMatchObject({ matchStatus: 'confirmed', matchManual: true });
    s.matches.markUnavailable(missing!.id);

    expect(s.runner.start({ projectId: s.projectId, scope: 'all' })).toBe(0); // nothing left to search
    expect(s.matches.reset(found!.id)).toMatchObject({ matchStatus: 'high', matchManual: false, bestCandidate: { sourceUrl: 'https://example.org/studio' } });
  });

  it('rejects a candidate that belongs to another track', async () => {
    const s = setup(catalog);
    s.runner.start({ projectId: s.projectId, scope: 'unmatched' });
    await s.finished;
    const [found, missing] = s.tracks.listByProject(s.projectId);
    const other = s.matches.listCandidates(found!.id)[0]!;
    expect(() => s.matches.select(missing!.id, other.id)).toThrow(/no longer available/);
  });

  it('records a failed search and continues', async () => {
    const s = setup(async (request) => {
      if (request.kind === 'recording' && request.title === 'Found Song') throw new Error('Offline.');
      return [];
    });
    s.runner.start({ projectId: s.projectId, scope: 'unmatched' });
    await s.finished;
    const [found, missing] = s.tracks.listByProject(s.projectId);
    expect(found).toMatchObject({ matchStatus: 'failed', matchMessage: 'Could not search Fake. Offline.' });
    expect(missing!.matchStatus).toBe('unavailable');
    expect(s.runner.start({ projectId: s.projectId, scope: 'unmatched' })).toBe(1); // only the failed one again
  });

  it('cancels between searches', async () => {
    const s = setup(async (_request, signal) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      signal.throwIfAborted();
      return [];
    });
    s.runner.start({ projectId: s.projectId, scope: 'unmatched' });
    s.runner.cancel(s.projectId);
    await s.finished;
    expect(s.events.at(-1)).toMatchObject({ state: 'cancelled', done: 0 });
    expect(s.tracks.listByProject(s.projectId).every((t) => t.matchStatus === 'pending')).toBe(true);
  });

  it('allows only one run at a time and reports it as current', async () => {
    const s = setup(vi.fn(async () => []));
    s.runner.start({ projectId: s.projectId, scope: 'unmatched' });
    expect(s.runner.current(s.projectId)).toMatchObject({ state: 'running', total: 2 });
    expect(() => s.runner.start({ projectId: s.projectId, scope: 'unmatched' })).toThrow(/already running/);
    await s.finished;
    expect(s.runner.current(s.projectId)).toBeNull();
  });

  it('deletes candidates when the playlist is replaced', async () => {
    const s = setup(catalog);
    s.runner.start({ projectId: s.projectId, scope: 'unmatched' });
    await s.finished;
    s.tracks.replaceForProject(s.projectId, 'csv', []);
    expect(db.prepare('SELECT COUNT(*) AS n FROM candidates').get()).toEqual({ n: 0 });
  });
});
