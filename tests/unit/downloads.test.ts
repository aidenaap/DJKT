import { afterEach, describe, expect, it } from 'vitest';
import { createDownloadRunner } from '../../src/core/downloads/download-runner';
import { toCandidate } from '../../src/core/providers/search/youtube';
import type { SearchProvider } from '../../src/core/providers/search/types';
import { openDatabase, type Database } from '../../src/core/storage/database';
import { createDownloadsRepository } from '../../src/core/storage/repositories/downloads';
import { createProjectsRepository } from '../../src/core/storage/repositories/projects';
import { createTracksRepository } from '../../src/core/storage/repositories/tracks';
import type { DownloadProgress } from '../../src/shared/types/api';

let db: Database;
afterEach(() => db?.close());

const videos: Record<string, ReturnType<typeof toCandidate>[]> = {
  'Good Song': [toCandidate({ id: 'goodsong001', title: 'Good Song', channel: 'Band - Topic', durationMs: 200_000 })],
  'Shaky Song': [toCandidate({ id: 'shakysong01', title: 'Band - Shaky Song (Live at Wembley)', channel: 'Fan', durationMs: 260_000 })],
};
const search: SearchProvider['search'] = async (request) => (request.kind === 'recording' ? (videos[request.title] ?? []) : []);

function setup(download: (videoId: string, folder: string, stem: string) => Promise<string>) {
  db = openDatabase(':memory:');
  const project = createProjectsRepository(db).create('P');
  const tracks = createTracksRepository(db);
  tracks.replaceForProject(project.id, 'csv', [
    { title: 'Good Song', artist: 'Band', album: null, durationMs: 200_000, isrc: null, sourceMetadata: {} },
    { title: 'Shaky Song', artist: 'Band', album: null, durationMs: 200_000, isrc: null, sourceMetadata: {} },
    { title: 'Missing Song', artist: 'Nobody', album: null, durationMs: 180_000, isrc: null, sourceMetadata: {} },
  ]);
  const downloads = createDownloadsRepository(db, tracks);
  let finish: () => void = () => {};
  const events: DownloadProgress[] = [];
  const runner = createDownloadRunner({
    downloads,
    provider: { id: 'youtube', label: 'YouTube', search },
    thresholds: () => ({ high: 90, review: 70 }),
    outputFolder: () => 'C:/Music/P',
    download: (id, folder, stem) => download(id, folder, stem),
    onProgress: (p) => {
      events.push(p);
      if (p.state !== 'running') finish();
    },
  });
  const run = (trackId?: number) =>
    new Promise<void>((resolve) => {
      finish = resolve;
      runner.start({ projectId: project.id, trackId });
    });
  return { projectId: project.id, tracks, runner, run, events };
}

describe('download runner', () => {
  it('downloads good matches, holds weak ones for review and records misses', async () => {
    const saved: string[] = [];
    const s = setup(async (id, folder, stem) => {
      saved.push(id);
      return `${folder}/${stem}.mp3`;
    });
    await s.run();
    const [good, shaky, missing] = s.tracks.listByProject(s.projectId);
    expect(saved).toEqual(['goodsong001']);
    expect(good!.download).toMatchObject({ status: 'done', filePath: 'C:/Music/P/Band - Good Song.mp3' });
    expect(shaky!.download?.status).toBe('needs-review');
    expect(shaky!.download?.source?.url).toBe('https://www.youtube.com/watch?v=shakysong01');
    expect(missing!.download).toMatchObject({ status: 'not-found', source: null });
    expect(s.events.at(-1)?.state).toBe('finished');
  });

  it('downloads a weak source when the user asks for that track', async () => {
    const saved: string[] = [];
    const s = setup(async (id) => {
      saved.push(id);
      return 'C:/Music/P/x.mp3';
    });
    await s.run();
    const shaky = s.tracks.listByProject(s.projectId)[1]!;
    await s.run(shaky.id);
    expect(saved).toEqual(['goodsong001', 'shakysong01']);
    expect(s.tracks.get(shaky.id)!.download?.status).toBe('done');
  });

  it('keeps the chosen video when the download fails, and retries it next run', async () => {
    let fail = true;
    const s = setup(async () => {
      if (fail) throw new Error('ffmpeg not found');
      return 'C:/Music/P/x.mp3';
    });
    await s.run();
    const good = s.tracks.listByProject(s.projectId)[0]!;
    expect(good.download).toMatchObject({ status: 'failed', message: 'ffmpeg not found' });
    expect(good.download?.source?.url).toContain('goodsong001');
    fail = false;
    await s.run();
    expect(s.tracks.get(good.id)!.download?.status).toBe('done');
  });
});
