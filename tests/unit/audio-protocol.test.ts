import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { audioResponse } from '../../src/main/security/audio-protocol';

describe('track-audio protocol', () => {
  const dir = mkdtempSync(join(tmpdir(), 'audio protocol ')); // a space, as in many Windows user folders
  const file = join(dir, 'Artist - Song (Original Mix).m4a');
  writeFileSync(file, Buffer.from('0123456789'));
  const lookup = (id: number) => (id === 7 ? file : null);

  it('serves the whole file with its audio type', async () => {
    const res = audioResponse('track-audio://track/7', null, lookup);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/mp4');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.text()).toBe('0123456789');
  });

  it('serves byte ranges for seeking', async () => {
    const res = audioResponse('track-audio://track/7', 'bytes=2-5', lookup);
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(await res.text()).toBe('2345');
    expect(await audioResponse('track-audio://track/7', 'bytes=-3', lookup).text()).toBe('789');
    expect(audioResponse('track-audio://track/7', 'bytes=20-', lookup).status).toBe(416);
  });

  it('explains what is missing instead of failing silently', async () => {
    const unknown = audioResponse('track-audio://track/8', null, lookup);
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toContain('Track 8 has no downloaded file');
    const gone = audioResponse('track-audio://track/9', null, () => join(dir, 'gone.mp3'));
    expect(await gone.text()).toContain('cannot read');
    expect(audioResponse('track-audio://other/7', null, lookup).status).toBe(400);
  });
});
