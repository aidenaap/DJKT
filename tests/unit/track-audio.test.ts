import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readTrackAudio } from '../../src/core/audio/read-track-audio';

describe('track audio for the cue editor', () => {
  const dir = mkdtempSync(join(tmpdir(), 'track audio ')); // a space, as in many Windows user folders
  const file = join(dir, 'YellowStraps;nelick - Frissons.m4a');
  writeFileSync(file, Buffer.from('0123456789'));

  it('reads the file with its audio type', async () => {
    const audio = await readTrackAudio(7, file);
    expect(audio.type).toBe('audio/mp4');
    expect(Buffer.from(audio.data).toString()).toBe('0123456789');
  });

  it('explains what is missing instead of failing silently', async () => {
    await expect(readTrackAudio(8, null)).rejects.toThrow('no downloaded file');
    await expect(readTrackAudio(9, join(dir, 'gone.mp3'))).rejects.toThrow('Cannot read');
  });
});
