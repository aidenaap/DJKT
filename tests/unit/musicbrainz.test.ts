import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMusicBrainzProvider, toLuceneQuery } from '../../src/core/providers/search/musicbrainz';
import { ProviderError } from '../../src/core/providers/search/types';

const fixture = readFileSync(join(__dirname, '../fixtures/musicbrainz-recordings.json'), 'utf8');
const json = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers });
const provider = (fetchImpl: typeof fetch) =>
  createMusicBrainzProvider({ userAgent: 'TestApp/1.0', timeoutMs: () => 5000, fetchImpl, minIntervalMs: 0 });
const search = { kind: 'recording', title: 'Mr. Brightside', artist: 'The Killers', exact: true, albumHint: 'Hot Fuss' } as const;
const signal = () => new AbortController().signal;

describe('toLuceneQuery', () => {
  it('quotes exact searches and escapes operators in loose ones', () => {
    expect(toLuceneQuery({ ...search, title: 'Say "Hi"' })).toBe('recording:"Say \\"Hi\\"" AND artist:"The Killers"');
    expect(toLuceneQuery({ ...search, title: 'AC/DC: (Live)', exact: false })).toBe('recording:(AC\\/DC\\: \\(Live\\)) AND artist:(The Killers)');
  });
});

describe('MusicBrainz provider', () => {
  it('maps recordings to candidates and sends the app User-Agent', async () => {
    const fetchImpl = vi.fn(async () => json(fixture));
    const results = await provider(fetchImpl as unknown as typeof fetch).search(search, signal());
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('https://musicbrainz.org/ws/2/recording?query=');
    expect((init.headers as Record<string, string>)['User-Agent']).toBe('TestApp/1.0');
    expect(results).toHaveLength(3);
    expect(results[0]).toMatchObject({
      providerItemId: 'rec-studio',
      artist: 'The Killers',
      album: 'Hot Fuss', // album hint wins over the earlier single
      durationMs: 222200,
      releaseYear: 2003,
      isrcs: ['GBFFP0300052'],
      sourceUrl: 'https://musicbrainz.org/recording/rec-studio',
    });
    expect(results[1]!.versionHints).toBe('live, 2009-07-04: Royal Albert Hall, London; Live');
    expect(results[2]!.album).toBeNull();
  });

  it('retries a busy response, then succeeds', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(json('', 503, { 'retry-after': '0.01' })).mockResolvedValueOnce(json(fixture));
    const results = await provider(fetchImpl).search(search, signal());
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(3);
  });

  it('gives up after bounded retries with a readable error', async () => {
    const fetchImpl = vi.fn(async () => json('', 503, { 'retry-after': '0.01' }));
    await expect(provider(fetchImpl).search(search, signal())).rejects.toThrow(ProviderError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('returns no candidates for an unknown ISRC', async () => {
    const fetchImpl = vi.fn(async () => json('{}', 404));
    expect(await provider(fetchImpl).search({ kind: 'isrc', isrc: 'USABC1234567', albumHint: null }, signal())).toEqual([]);
  });

  it('stops immediately when cancelled', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async () => {
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    });
    await expect(provider(fetchImpl).search(search, controller.signal)).rejects.toBeDefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
