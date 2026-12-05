import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportProject, targetPath } from '../../src/core/export/export-project';
import { buildM3u } from '../../src/core/export/m3u';
import { ensurePlainM4a, isFragmentedMp4 } from '../../src/core/audio/m4a-container';
import { buildRekordboxXml, fileKind, fileUri } from '../../src/core/export/rekordbox-xml';
import { normalizeCues, withDownbeat } from '../../src/core/cues/user-cues';
import type { ExportTrack } from '../../src/core/export/types';
import type { AnalysisResult, CuePoint } from '../../src/shared/types/api';
import { exportStartSchema } from '../../src/shared/validation/schemas';

const analysis: AnalysisResult = {
  analyzerVersion: 1,
  durationSec: 240,
  bpm: 169.99,
  bpmConfidence: 0.9,
  grid: { firstBeatSec: 0.1, firstDownbeatSec: 0.452, beatsPerBar: 4, downbeatConfidence: 0.8 },
  key: 'F#m',
  camelot: '11A',
  keyConfidence: 0.8,
  lowConfidence: false,
  cues: {
    confidence: 0.8,
    lowConfidence: false,
    sections: [{ label: 'intro', startSec: 0.452, bars: 16 }, { label: 'drop', startSec: 23.04, bars: 32 }],
    points: [
      { name: 'Intro', kind: 'hot', slot: 0, startSec: 0.452, section: 'intro', memory: true },
      { name: 'Drop', kind: 'hot', slot: 2, startSec: 23.04, section: 'drop', memory: false },
    ],
  },
};

const track = (over: Partial<ExportTrack> = {}): ExportTrack => ({
  title: 'Rock & Roll "Live"',
  artist: 'A <B>',
  album: null,
  durationMs: 240400,
  filePath: 'C:\\Music\\My Set\\A - Song #1.mp3',
  analysis,
  cues: analysis.cues!.points,
  ...over,
});

describe('rekordbox xml', () => {
  it('encodes Windows paths as rekordbox file URIs', () => {
    expect(fileUri('C:\\Music\\My Set\\A - Song #1.mp3')).toBe('file://localhost/C:/Music/My%20Set/A%20-%20Song%20%231.mp3');
    expect(fileUri('/home/me/a b.mp3')).toBe('file://localhost/home/me/a%20b.mp3');
  });

  it('writes rounded AverageBpm, key, a precise grid and the playlist in order', () => {
    const xml = buildRekordboxXml('Friday & more', [track(), track({ analysis: null, cues: [], title: 'Two' })]);
    expect(xml).toContain('Name="Rock &amp; Roll &quot;Live&quot;" Artist="A &lt;B&gt;"');
    expect(xml).toContain('TotalTime="240" AverageBpm="170.00" Tonality="F#m"');
    expect(xml).toContain('<TEMPO Inizio="0.452" Bpm="169.99" Metro="4/4" Battito="1"/>');
    expect(xml).toContain('<POSITION_MARK Name="Intro" Type="0" Start="0.452" Num="0" Red="40" Green="226" Blue="20"/>');
    expect(xml).toContain('<POSITION_MARK Name="Intro" Type="0" Start="0.452" Num="-1"/>');
    expect(xml).toContain('<POSITION_MARK Name="Drop" Type="0" Start="23.040" Num="2" Red="230" Green="40" Blue="40"/>');
    expect(xml).not.toContain('Start="23.040" Num="-1"');
    expect(xml).toContain('<TRACK TrackID="2" Name="Two" Artist="A &lt;B&gt;" Album="" TotalTime="240" AverageBpm="0.00" Tonality=""');
    expect(xml).toContain('<NODE Name="Friday &amp; more" Type="1" KeyType="0" Entries="2">');
    expect(xml.indexOf('<TRACK Key="1"/>')).toBeLessThan(xml.indexOf('<TRACK Key="2"/>'));
  });

  it('writes the cues it is given, such as the user’s edited ones', () => {
    const xml = buildRekordboxXml('Set', [track({ cues: [{ name: 'My cue', kind: 'hot', slot: 7, startSec: 12.5, section: 'outro', memory: true }] })]);
    expect(xml).toContain('<POSITION_MARK Name="My cue" Type="0" Start="12.500" Num="7" Red="180" Green="50" Blue="255"/>');
    expect(xml).not.toContain('Name="Drop"');
  });
});

describe('user cues', () => {
  it('folds memory cues that copy a hot cue into its memory flag', () => {
    const points = normalizeCues([
      { name: 'Intro', kind: 'hot', slot: 0, startSec: 0.452, section: 'intro' } as CuePoint,
      { name: 'Intro', kind: 'memory', slot: null, startSec: 0.46, section: 'intro' } as CuePoint,
      { name: 'Build', kind: 'memory', slot: null, startSec: 15.5, section: 'build' } as CuePoint,
    ]);
    expect(points.map((p) => [p.name, p.kind, p.memory])).toEqual([['Intro', 'hot', true], ['Build', 'memory', true]]);
  });

  it('moves bar 1 of the export grid to the user’s downbeat', () => {
    expect(withDownbeat(analysis, 1.8)?.grid.firstDownbeatSec).toBe(1.8);
    expect(withDownbeat(analysis, null)).toBe(analysis);
  });
});

describe('m3u', () => {
  it('lists tracks with duration and paths relative to the playlist folder', () => {
    const m3u = buildM3u([track({ filePath: join('/lib', 'set', 'a.mp3'), durationMs: null })], join('/lib', 'set'));
    expect(m3u).toBe('#EXTM3U\r\n#EXTINF:-1,A <B> - Rock & Roll "Live"\r\na.mp3\r\n');
  });
});

describe('exportProject', () => {
  it('writes the xml, m3u8 and a zip next to the audio', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'export-'));
    const filePath = join(folder, 'a.mp3');
    await writeFile(filePath, 'audio');
    const r = await exportProject({ name: 'Set', folder, fileStem: 'Set', tracks: [track({ filePath })], target: 'rekordbox', zip: true });
    expect(r).toMatchObject({ tracks: 1, analyzed: 1 });
    expect(await readFile(r.m3uPath, 'utf8')).toContain('\r\na.mp3\r\n');
    expect(await readFile(r.libraryPath!, 'utf8')).toContain('a.mp3');
    expect((await stat(r.zipPath!)).size).toBeGreaterThan(0);
  });

  it('adds a rekordbox.xml for the other computer’s folder to a portable zip', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'export-'));
    const filePath = join(folder, 'a b.mp3');
    await writeFile(filePath, 'audio');
    const r = await exportProject({ name: 'Set', folder, fileStem: 'Set', tracks: [track({ filePath })], target: 'rekordbox', zip: true, targetFolder: 'D:\\DJ\\Set\\' });
    const zip = await readFile(r.zipPath!, 'latin1');
    expect(zip).toContain('Set - rekordbox.xml');
    expect(zip).toContain('Location="file://localhost/D:/DJ/Set/a%20b.mp3"');
    expect(await readFile(r.libraryPath!, 'utf8')).not.toContain('D:/DJ');
  });

  it('joins file names with the other computer’s separator', () => {
    expect(targetPath('C:\\Music\\Set', 'a.mp3')).toBe('C:\\Music\\Set\\a.mp3');
    expect(targetPath('/Users/me/Music/Set/', 'a.mp3')).toBe('/Users/me/Music/Set/a.mp3');
  });

  it('accepts only full folder paths for a portable zip', () => {
    expect(exportStartSchema.safeParse({ projectId: 1, target: 'serato', zip: true, targetFolder: 'Music/Set' }).success).toBe(false);
    expect(exportStartSchema.parse({ projectId: 1, target: 'traktor', zip: true, targetFolder: ' /Users/me/Set ' }).targetFolder).toBe('/Users/me/Set');
    expect(exportStartSchema.parse({ projectId: 1, target: 'rekordbox', zip: false }).targetFolder).toBeNull();
    expect(exportStartSchema.safeParse({ projectId: 1, zip: false }).success).toBe(false);
  });

  it('refuses an export with no downloaded tracks', async () => {
    await expect(exportProject({ name: 'Set', folder: tmpdir(), fileStem: 'Set', tracks: [], target: 'rekordbox', zip: false })).rejects.toThrow('No downloaded tracks');
  });
});

describe('M4A container fix for rekordbox', () => {
  const ffmpeg = (args: string[]) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=3', '-c:a', 'aac', ...args]);
  const hasFfmpeg = (() => {
    try {
      execFileSync('ffmpeg', ['-version']);
      return true;
    } catch {
      return false;
    }
  })();

  it.skipIf(!hasFfmpeg)('spots fragmented (DASH) M4A and rewrites it as a plain MP4 with the same audio', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'm4a-'));
    const frag = join(dir, 'frag.m4a');
    const plain = join(dir, 'plain.m4a');
    ffmpeg(['-movflags', '+dash+global_sidx+frag_keyframe', '-f', 'mp4', frag]);
    ffmpeg([plain]);
    expect(await isFragmentedMp4(frag)).toBe(true);
    expect(await isFragmentedMp4(plain)).toBe(false);
    expect(await ensurePlainM4a(frag, 'ffmpeg')).toBe(true);
    expect(await isFragmentedMp4(frag)).toBe(false);
    expect(await ensurePlainM4a(plain, 'ffmpeg')).toBe(false);
    const probe = execFileSync('ffmpeg', ['-i', frag, '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    expect(probe).toBe('');
  });

  it('labels files with the Kind rekordbox uses', () => {
    expect(fileKind('C:\\Music\\a.m4a')).toBe('M4A File');
    expect(fileKind('/m/b.MP3')).toBe('MP3 File');
    expect(fileKind('/m/c.ogg')).toBe('');
  });
});
