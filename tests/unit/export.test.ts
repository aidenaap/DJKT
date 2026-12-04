import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportProject } from '../../src/core/export/export-project';
import { buildM3u } from '../../src/core/export/m3u';
import { buildRekordboxXml, fileUri } from '../../src/core/export/rekordbox-xml';
import type { ExportTrack } from '../../src/core/export/types';
import type { AnalysisResult } from '../../src/shared/types/api';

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
      { name: 'Intro', kind: 'hot', slot: 0, startSec: 0.452, section: 'intro' },
      { name: 'Intro', kind: 'memory', slot: null, startSec: 0.452, section: 'intro' },
      { name: 'Drop', kind: 'hot', slot: 2, startSec: 23.04, section: 'drop' },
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
  ...over,
});

describe('rekordbox xml', () => {
  it('encodes Windows paths as rekordbox file URIs', () => {
    expect(fileUri('C:\\Music\\My Set\\A - Song #1.mp3')).toBe('file://localhost/C:/Music/My%20Set/A%20-%20Song%20%231.mp3');
    expect(fileUri('/home/me/a b.mp3')).toBe('file://localhost/home/me/a%20b.mp3');
  });

  it('writes rounded AverageBpm, key, a precise grid and the playlist in order', () => {
    const xml = buildRekordboxXml('Friday & more', [track(), track({ analysis: null, title: 'Two' })]);
    expect(xml).toContain('Name="Rock &amp; Roll &quot;Live&quot;" Artist="A &lt;B&gt;"');
    expect(xml).toContain('TotalTime="240" AverageBpm="170.00" Tonality="F#m"');
    expect(xml).toContain('<TEMPO Inizio="0.452" Bpm="169.99" Metro="4/4" Battito="1"/>');
    expect(xml).toContain('<POSITION_MARK Name="Intro" Type="0" Start="0.452" Num="0" Red="40" Green="226" Blue="20"/>');
    expect(xml).toContain('<POSITION_MARK Name="Intro" Type="0" Start="0.452" Num="-1"/>');
    expect(xml).toContain('<POSITION_MARK Name="Drop" Type="0" Start="23.040" Num="2" Red="230" Green="40" Blue="40"/>');
    expect(xml).toContain('<TRACK TrackID="2" Name="Two" Artist="A &lt;B&gt;" Album="" TotalTime="240" AverageBpm="0.00" Tonality=""');
    expect(xml).toContain('<NODE Name="Friday &amp; more" Type="1" KeyType="0" Entries="2">');
    expect(xml.indexOf('<TRACK Key="1"/>')).toBeLessThan(xml.indexOf('<TRACK Key="2"/>'));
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
    const r = await exportProject({ name: 'Set', folder, fileStem: 'Set', tracks: [track({ filePath })], zip: true });
    expect(r).toMatchObject({ tracks: 1, analyzed: 1 });
    expect(await readFile(r.m3uPath, 'utf8')).toContain('\r\na.mp3\r\n');
    expect(await readFile(r.xmlPath, 'utf8')).toContain('a.mp3');
    expect((await stat(r.zipPath!)).size).toBeGreaterThan(0);
  });

  it('refuses an export with no downloaded tracks', async () => {
    await expect(exportProject({ name: 'Set', folder: tmpdir(), fileStem: 'Set', tracks: [], zip: false })).rejects.toThrow('No downloaded tracks');
  });
});
