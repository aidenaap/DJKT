import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import NodeID3 from 'node-id3';
import { describe, expect, it } from 'vitest';
import { exportProject } from '../../src/core/export/export-project';
import { replaceSeratoFrames } from '../../src/core/export/id3-geob';
import { seratoBeatGrid, seratoMarkers2 } from '../../src/core/export/serato-tags';
import { buildTraktorNml, traktorLocation } from '../../src/core/export/traktor-nml';
import type { ExportTrack } from '../../src/core/export/types';
import type { AnalysisResult, CuePoint } from '../../src/shared/types/api';

const cues: CuePoint[] = [
  { name: 'Intro', kind: 'hot', slot: 0, startSec: 0.452, section: 'intro', memory: true },
  { name: 'Build', kind: 'memory', slot: null, startSec: 15.5, section: 'build', memory: true },
  { name: 'Drop', kind: 'hot', slot: 2, startSec: 23.04, section: 'drop', memory: false },
];
const analysis = {
  durationSec: 240,
  bpm: 169.99,
  bpmConfidence: 0.9,
  key: 'F#m',
  camelot: '11A',
  keyConfidence: 0.8,
  grid: { firstBeatSec: 0.1, firstDownbeatSec: 0.452, beatsPerBar: 4, downbeatConfidence: 0.8 },
  lowConfidence: false,
} as AnalysisResult;
const track = (filePath: string): ExportTrack => ({ title: 'A & B', artist: 'DJ', album: null, durationMs: 240400, filePath, analysis, cues });

/** The Markers2 payload: strip the header and padding, then decode the base64. */
const decodeMarkers2 = (tag: Buffer) => Buffer.from(tag.subarray(2).toString('latin1').replace(/[\0\n]/g, ''), 'base64');

describe('Serato tags', () => {
  it('encodes hot cues in Markers2 and skips memory-only cues', () => {
    const tag = seratoMarkers2(cues);
    expect(tag.subarray(0, 2)).toEqual(Buffer.from([1, 1]));
    expect(tag.length).toBe(470);
    const payload = decodeMarkers2(tag);
    expect(payload.subarray(0, 2)).toEqual(Buffer.from([1, 1]));
    const at = payload.indexOf('CUE\0');
    // type, length, then 00 index position(ms) 00 rgb 00 00 name\0
    expect(payload.readUInt32BE(at + 4)).toBe(12 + 'Intro'.length + 1);
    expect([...payload.subarray(at + 8, at + 20)]).toEqual([0, 0, 0, 0, 0x01, 0xc4, 0, 0x00, 0xcc, 0x00, 0, 0]);
    expect(payload.toString('utf8')).toContain('Drop\0');
    expect(payload.toString('utf8')).not.toContain('Build');
    expect(payload.includes(Buffer.from('BPMLOCK\0'))).toBe(true);
  });

  it('writes a one-marker beat grid', () => {
    const grid = seratoBeatGrid(0.452, 124);
    expect(grid.length).toBe(15);
    expect(grid.readUInt32BE(2)).toBe(1);
    expect(grid.readFloatBE(6)).toBeCloseTo(0.452, 5);
    expect(grid.readFloatBE(10)).toBe(124);
  });

  it('replaces only Serato GEOB frames and keeps the rest of the tag and audio', () => {
    const audio = Buffer.from('FRAMEDATA');
    const tagged = Buffer.concat([NodeID3.create({ title: 'Keep me', bpm: '124' }), audio]);
    const once = replaceSeratoFrames(tagged, [{ description: 'Serato Markers2', data: Buffer.from('one') }]);
    const twice = replaceSeratoFrames(once, [{ description: 'Serato Markers2', data: Buffer.from('two') }]);
    expect(twice.subarray(-audio.length)).toEqual(audio);
    expect(twice.includes(Buffer.from('one'))).toBe(false);
    expect(twice.includes(Buffer.from('Serato Markers2\0two'))).toBe(true);
    const tags = NodeID3.read(twice);
    expect(tags.title).toBe('Keep me');
    expect(tags.bpm).toBe('124');
  });

  it('writes the tags into each MP3 on a Serato export', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'serato-'));
    const filePath = join(folder, 'a.mp3');
    await writeFile(filePath, Buffer.concat([NodeID3.create({ title: 'Song' }), Buffer.from('audio')]));
    const r = await exportProject({ name: 'Set', folder, fileStem: 'Set', tracks: [track(filePath)], target: 'serato', zip: false });
    expect(r).toMatchObject({ target: 'serato', libraryPath: null, tagged: 1 });
    const file = await readFile(filePath);
    expect(file.includes(Buffer.from('Serato Markers2\0'))).toBe(true);
    expect(file.includes(Buffer.from('Serato BeatGrid\0'))).toBe(true);
    expect(NodeID3.read(file).title).toBe('Song');
  });
});

describe('Traktor nml', () => {
  it('splits Windows and Mac paths into volume, folders and file', () => {
    expect(traktorLocation('C:\\Users\\Me\\Music\\a b.mp3')).toEqual({ VOLUME: 'C:', DIR: '/:Users/:Me/:Music/:', FILE: 'a b.mp3', key: 'C:/:Users/:Me/:Music/:a b.mp3' });
    expect(traktorLocation('/Users/me/Set/a.mp3')).toMatchObject({ VOLUME: 'Macintosh HD', DIR: '/:Users/:me/:Set/:', FILE: 'a.mp3' });
  });

  it('writes BPM, key, the grid and hot cues, and the playlist', () => {
    const nml = buildTraktorNml('Friday & more', [track('C:\\Music\\a.mp3')]);
    expect(nml).toContain('<ENTRY TITLE="A &amp; B" ARTIST="DJ">');
    expect(nml).toContain('<TEMPO BPM="169.990000" BPM_QUALITY="100.000000"></TEMPO>');
    expect(nml).toContain('<MUSICAL_KEY VALUE="18"></MUSICAL_KEY>');
    expect(nml).toContain('NAME="AutoGrid" DISPL_ORDER="0" TYPE="4" START="452.000000" LEN="0.000000" REPEATS="-1" HOTCUE="-1"');
    expect(nml).toContain('NAME="Intro" DISPL_ORDER="0" TYPE="0" START="452.000000" LEN="0.000000" REPEATS="-1" HOTCUE="0"');
    expect(nml).toContain('NAME="Build" DISPL_ORDER="0" TYPE="0" START="15500.000000" LEN="0.000000" REPEATS="-1" HOTCUE="-1"');
    expect(nml).toContain('<NODE TYPE="PLAYLIST" NAME="Friday &amp; more">');
    expect(nml).toContain('<PRIMARYKEY TYPE="TRACK" KEY="C:/:Music/:a.mp3"></PRIMARYKEY>');
  });
});
