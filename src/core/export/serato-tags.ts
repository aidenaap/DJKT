import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import NodeID3 from 'node-id3';
import type { CuePoint, SectionLabel } from '../../shared/types/api';
import { replaceSeratoFrames, UnsupportedTagError } from './id3-geob';
import type { ExportTrack } from './types';

/**
 * Serato DJ reads hot cues and the beat grid from GEOB tags in the file itself ("Serato Markers2" and
 * "Serato BeatGrid"), so the cues travel with the MP3. Layout per the reverse-engineered docs at
 * https://github.com/Holzhaus/serato-tags, which Mixxx also follows.
 */

/** Serato's own cue palette, nearest to each section color. */
const SERATO_RGB: Record<SectionLabel, number> = {
  intro: 0x00cc00,
  main: 0xcc8800,
  build: 0xcccc00,
  drop: 0xcc0000,
  breakdown: 0x0000cc,
  outro: 0x8800cc,
};
const MIN_MARKERS2 = 470;
const NAME_BYTES = 50;

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
};
const rgb = (n: number) => Buffer.from([(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
const entry = (type: string, data: Buffer) => Buffer.concat([Buffer.from(`${type}\0`, 'latin1'), u32(data.length), data]);

/** A UTF-8 name cut to Serato's limit without splitting a character, then null-terminated. */
function cueName(name: string): Buffer {
  let bytes = Buffer.from(name, 'utf8');
  while (bytes.length > NAME_BYTES) bytes = Buffer.from((name = [...name].slice(0, -1).join('')), 'utf8');
  return Buffer.concat([bytes, Buffer.from([0])]);
}

/** "Serato Markers2": track color, hot cues A-H (memory-only cues have no Serato equivalent) and an unlocked grid. */
export function seratoMarkers2(cues: CuePoint[]): Buffer {
  const hot = cues.filter((c) => c.kind === 'hot' && c.slot !== null);
  const payload = Buffer.concat([
    Buffer.from([1, 1]),
    entry('COLOR', Buffer.from([0, 0xff, 0xff, 0xff])),
    ...hot.map((c) =>
      entry('CUE', Buffer.concat([Buffer.from([0, c.slot!]), u32(Math.round(c.startSec * 1000)), Buffer.from([0]), rgb(SERATO_RGB[c.section]), Buffer.alloc(2), cueName(c.name)])),
    ),
    entry('BPMLOCK', Buffer.from([0])),
    Buffer.from([0]),
  ]);
  // Base64 without padding, a line feed every 72 characters, after a 2-byte header; padded with nulls to 470 bytes.
  const b64 = payload.toString('base64').replace(/=+$/, '').replace(/(.{72})(?=.)/g, '$1\n');
  const tag = Buffer.concat([Buffer.from([1, 1]), Buffer.from(b64, 'latin1')]);
  return Buffer.concat([tag, Buffer.alloc(Math.max(1, MIN_MARKERS2 - tag.length))]);
}

/** "Serato BeatGrid": one terminal marker, the first downbeat at the track's constant BPM. */
export function seratoBeatGrid(downbeatSec: number, bpm: number): Buffer {
  const b = Buffer.alloc(15);
  b.writeUInt16BE(0x0100, 0);
  b.writeUInt32BE(1, 2);
  b.writeFloatBE(downbeatSec, 6);
  b.writeFloatBE(bpm, 10);
  b.writeUInt8(0, 14); // footer
  return b;
}

/**
 * Writes the track's hot cues and grid into its MP3, replacing earlier Serato tags. Returns false for other formats.
 * Tags that cannot be edited in place (ID3v2.2, unsynchronised) are first rewritten as ID3v2.3.
 */
export async function writeSeratoTags(t: ExportTrack): Promise<boolean> {
  if (extname(t.filePath).toLowerCase() !== '.mp3' || !t.analysis) return false;
  const frames = [
    { description: 'Serato Markers2', data: seratoMarkers2(t.cues) },
    { description: 'Serato BeatGrid', data: seratoBeatGrid(t.analysis.grid.firstDownbeatSec, t.analysis.bpm) },
  ];
  let file = await readFile(t.filePath);
  let next: Buffer;
  try {
    next = replaceSeratoFrames(file, frames);
  } catch (e) {
    if (!(e instanceof UnsupportedTagError)) throw e;
    await NodeID3.Promise.update({}, t.filePath);
    file = await readFile(t.filePath);
    next = replaceSeratoFrames(file, frames);
  }
  await writeFile(t.filePath, next);
  return true;
}
