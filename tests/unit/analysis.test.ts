import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import NodeID3 from 'node-id3';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnalysisRunner } from '../../src/core/analysis/analysis-runner';
import { writeTags } from '../../src/core/analysis/tags';
import { openDatabase, type Database } from '../../src/core/storage/database';
import { createAnalysisRepository } from '../../src/core/storage/repositories/analysis';
import { createCuesRepository } from '../../src/core/storage/repositories/cues';
import { createDownloadsRepository } from '../../src/core/storage/repositories/downloads';
import { createProjectsRepository } from '../../src/core/storage/repositories/projects';
import { createTracksRepository } from '../../src/core/storage/repositories/tracks';
import type { AnalysisProgress, AnalysisResult } from '../../src/shared/types/api';
import type { BpmRange } from '../../src/shared/validation/schemas';

let db: Database | null = null;
let dir: string;
afterEach(() => {
  db?.close();
  db = null;
  rmSync(dir, { recursive: true, force: true });
});

const result = (bpm: number, key: string, lowConfidence = false): AnalysisResult => ({
  analyzerVersion: 1,
  durationSec: 200,
  bpm,
  bpmConfidence: 0.98,
  grid: { firstBeatSec: 0.12, firstDownbeatSec: 0.12, beatsPerBar: 4, downbeatConfidence: 0.8 },
  key,
  camelot: '8A',
  keyConfidence: 0.5,
  lowConfidence,
});

const source = { videoId: 'abcdefghijk', title: 'T', artist: 'A', durationMs: null, score: 95, reasons: [], url: 'https://www.youtube.com/watch?v=abcdefghijk' };

/** Four tracks: three downloaded (MP3, M4A, MP3), one not. */
function setup(analyze: (filePath: string) => Promise<AnalysisResult>, workers = 2, version = () => 1, bpmRange = (): BpmRange => '70-140') {
  dir = mkdtempSync(join(tmpdir(), 'analysis-'));
  const database = (db = openDatabase(':memory:'));
  const project = createProjectsRepository(database).create('P');
  const tracks = createTracksRepository(database);
  const rows = tracks.replaceForProject(
    project.id,
    'csv',
    ['One', 'Two', 'Three', 'Four'].map((title) => ({ title, artist: 'A', album: null, durationMs: null, isrc: null, sourceMetadata: {} })),
  );
  const files = [join(dir, 'one.mp3'), join(dir, 'two.m4a'), join(dir, 'three.mp3')];
  const downloads = createDownloadsRepository(database, tracks);
  files.forEach((file, i) => {
    writeFileSync(file, Buffer.alloc(1000));
    downloads.save(rows[i]!.id, 'done', source, { filePath: file });
  });

  const analyzed: string[] = [];
  const ranges: [number, number][] = [];
  const events: AnalysisProgress[] = [];
  let finish: () => void = () => {};
  const runner = createAnalysisRunner({
    analysis: createAnalysisRepository(database, tracks),
    analyzer: {
      ready: async () => ({ version: version(), workers }),
      analyze: (filePath, range) => {
        analyzed.push(filePath);
        ranges.push(range);
        return analyze(filePath);
      },
    },
    bpmRange,
    writeTags: async (filePath) => filePath.endsWith('.mp3'),
    onProgress: (p) => {
      events.push(p);
      if (p.state !== 'running') finish();
    },
  });
  const run = async () => {
    const done = new Promise<void>((resolve) => (finish = resolve));
    const total = await runner.start(project.id);
    if (total > 0) await done;
    return total;
  };
  return { projectId: project.id, tracks, runner, run, events, analyzed, ranges, files, cues: createCuesRepository(database, tracks) };
}

describe('analysis runner', () => {
  it('analyzes downloaded tracks in parallel and stores the results', async () => {
    const s = setup(async (f) => result(f.endsWith('.mp3') ? 128 : 174.02, 'Am', !f.endsWith('.mp3')));
    expect(await s.run()).toBe(3);
    const [one, two, , four] = s.tracks.listByProject(s.projectId);
    expect(one!.analysis).toMatchObject({ status: 'done', tagsWritten: true, result: { bpm: 128, key: 'Am' } });
    expect(two!.analysis).toMatchObject({ status: 'done', tagsWritten: false, result: { bpm: 174.02, lowConfidence: true } });
    expect(four!.analysis).toBeNull();
    expect(s.events.at(-1)?.state).toBe('finished');
  });

  it('reuses results for unchanged files and re-analyzes changed or failed ones', async () => {
    let fail = true;
    const s = setup(async (f) => {
      if (f.endsWith('.m4a') && fail) throw new Error('This audio format needs ffmpeg.');
      return result(128, 'Am');
    });
    await s.run();
    expect(s.tracks.listByProject(s.projectId)[1]!.analysis).toMatchObject({ status: 'failed', message: 'This audio format needs ffmpeg.' });

    fail = false;
    s.analyzed.length = 0;
    expect(await s.run()).toBe(1); // only the failed one
    expect(s.analyzed).toEqual([s.files[1]]);

    writeFileSync(s.files[0]!, Buffer.alloc(2000)); // e.g. re-downloaded
    s.analyzed.length = 0;
    expect(await s.run()).toBe(1); // only the changed one
    expect(s.analyzed).toEqual([s.files[0]]);
    expect(await s.run()).toBe(0);
  });

  it('saves a BPM and key the user fixed, clears Check and keeps the result on the next run', async () => {
    const { projectId, tracks, runner, run, analyzed } = setup(async () => result(85.02, 'Am', true));
    await run();
    const first = tracks.listByProject(projectId)[0]!;
    const fixed = await runner.edit({ trackId: first.id, bpm: 170.04, key: 'F#m' });
    expect(fixed.analysis?.result).toMatchObject({ bpm: 170.04, key: 'F#m', camelot: '11A', lowConfidence: false, edited: true });
    expect(fixed.analysis?.result?.grid.firstBeatSec).toBe(0.12);
    analyzed.length = 0;
    expect(await run()).toBe(0);
    await expect(runner.edit({ trackId: tracks.listByProject(projectId)[3]!.id, bpm: 120, key: 'C' })).rejects.toThrow('Analyze this track first.');
  });

  it('keeps the user’s BPM and key when a newer analyzer runs again', async () => {
    let version = 1;
    const { projectId, tracks, runner, run } = setup(async () => result(85.02, 'Am', true), 2, () => version);
    await run();
    await runner.edit({ trackId: tracks.listByProject(projectId)[0]!.id, bpm: 170, key: 'F#m' });
    version = 2;
    expect(await run()).toBe(3);
    const [first, second] = tracks.listByProject(projectId);
    expect(first!.analysis?.result).toMatchObject({ bpm: 170, key: 'F#m', camelot: '11A', lowConfidence: false, edited: true });
    expect(second!.analysis?.result).toMatchObject({ bpm: 85.02, key: 'Am', lowConfidence: true });
  });

  it('sends the BPM range and re-analyzes when it changes, keeping the user’s BPM', async () => {
    let range: BpmRange = '70-140';
    const { projectId, tracks, runner, run, ranges } = setup(async () => result(85.02, 'Am'), 2, () => 1, () => range);
    await run();
    expect(ranges[0]).toEqual([70, 140]);
    await runner.edit({ trackId: tracks.listByProject(projectId)[0]!.id, bpm: 170, key: 'F#m' });
    expect(await run()).toBe(0);
    range = '88-176';
    expect(await run()).toBe(3);
    expect(ranges.at(-1)).toEqual([88, 176]);
    expect(tracks.listByProject(projectId)[0]!.analysis?.result).toMatchObject({ bpm: 170, edited: true });
  });

  it('keeps the user’s cues apart from the analysis until they reset them', async () => {
    let version = 1;
    const { projectId, tracks, run, cues } = setup(async () => result(128, 'Am'), 2, () => version);
    await run();
    const id = tracks.listByProject(projectId)[0]!.id;
    const saved = cues.save(id, [
      { name: 'Late', kind: 'memory', slot: null, startSec: 60, section: 'outro', memory: true },
      { name: 'Start', kind: 'hot', slot: 0, startSec: 1.5, section: 'intro', memory: false },
    ], 0.75);
    expect(saved.userCues?.map((c) => [c.name, c.memory])).toEqual([['Start', false], ['Late', true]]);
    expect(saved.userDownbeatSec).toBe(0.75);
    version = 2;
    await run();
    expect(tracks.get(id)?.userCues).toHaveLength(2);
    expect(tracks.get(id)?.userDownbeatSec).toBe(0.75);
    expect(cues.clear(id)).toMatchObject({ userCues: null, userDownbeatSec: null });
  });

  it('stops after repeated failures', async () => {
    const s = setup(async () => {
      throw new Error('The audio analyzer stopped.');
    }, 1);
    await s.run();
    expect(s.events.at(-1)).toMatchObject({ state: 'stopped', message: expect.stringContaining('3 tracks in a row failed') });
    expect(s.tracks.listByProject(s.projectId).filter((t) => t.analysis?.status === 'failed')).toHaveLength(3);
  });
});

describe('tags', () => {
  it('writes TBPM as a whole number and TKEY, keeping other frames', async () => {
    dir = mkdtempSync(join(tmpdir(), 'tags-'));
    const file = join(dir, 't.mp3');
    writeFileSync(file, NodeID3.create({ title: 'Keep me' }));
    expect(await writeTags(file, result(127.96, 'F#m'))).toBe(true);
    expect(NodeID3.read(file)).toMatchObject({ title: 'Keep me', bpm: '128', initialKey: 'F#m' });
    expect(await writeTags(join(dir, 't.m4a'), result(128, 'Am'))).toBe(false);
  });
});
