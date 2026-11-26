import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePlaylistFile, previewPlaylistFile } from '../../src/core/playlist/import-file';
import { parseDuration, parseIsrc } from '../../src/core/playlist/normalizers/fields';
import { parseCsv } from '../../src/core/playlist/parsers/csv';

const fixture = (name: string) => ({ fileName: name, text: readFileSync(join(__dirname, '../fixtures', name), 'utf8') });

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, embedded newlines, CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi""\nthere"\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
  });

  it('detects semicolon and tab delimiters', () => {
    expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('field normalizers', () => {
  it('parses clock, millisecond and second durations', () => {
    expect(parseDuration('3:45')).toBe(225_000);
    expect(parseDuration('1:02:03')).toBe(3_723_000);
    expect(parseDuration('215000')).toBe(215_000);
    expect(parseDuration('215')).toBe(215_000);
    expect(parseDuration('215', true)).toBe(215);
    expect(parseDuration('n/a')).toBeNull();
  });

  it('normalizes ISRCs and rejects invalid ones', () => {
    expect(parseIsrc('us-abc-12-34567')).toBe('USABC1234567');
    expect(parseIsrc('nope')).toBeNull();
  });
});

describe('Spotify account export', () => {
  it('lists every playlist and skips episodes', () => {
    expect(previewPlaylistFile(fixture('spotify-playlist1.json'))).toEqual({
      status: 'ready',
      sourceType: 'spotify-account-export',
      playlists: [
        { name: 'Warm-up', trackCount: 2, skipped: 1 },
        { name: 'Peak time', trackCount: 1, skipped: 0 },
      ],
    });
  });

  it('keeps order, version wording and the track URI', () => {
    const [warmUp] = parsePlaylistFile(fixture('spotify-playlist1.json'), null).playlists;
    expect(warmUp!.tracks.map((t) => t.title)).toEqual(['Song Title (Remastered 2011)', 'Canción - Live']);
    expect(warmUp!.tracks[0]).toMatchObject({ artist: 'First Artist', album: 'Old Album', sourceMetadata: { spotifyUri: 'spotify:track:aaa' } });
  });
});

describe('CSV exports', () => {
  it('auto-maps Exportify columns', () => {
    const { sourceType, playlists } = parsePlaylistFile(fixture('exportify.csv'), null);
    expect(sourceType).toBe('csv');
    expect(playlists[0]!.name).toBe('exportify');
    expect(playlists[0]!.skipped).toBe(1);
    expect(playlists[0]!.tracks).toEqual([
      { title: 'Song, With Comma', artist: 'Artist A, Artist B', album: 'Album "Quoted"', durationMs: 215_000, isrc: 'USABC1234567', sourceMetadata: {} },
      { title: 'Second (Radio Edit)', artist: 'Artist C', album: null, durationMs: 187_500, isrc: null, sourceMetadata: {} },
    ]);
  });

  it('asks for a mapping when columns are unfamiliar, then imports with it', () => {
    const file = fixture('unknown-columns.csv');
    const preview = previewPlaylistFile(file);
    expect(preview).toMatchObject({ status: 'needs-mapping', headers: ['Nummer', 'Lied', 'Interpret', 'Länge'] });
    const { playlists } = parsePlaylistFile(file, { title: 1, artist: 2, album: null, duration: 3, isrc: null });
    expect(playlists[0]!.tracks[1]).toMatchObject({ title: 'Zweites Lied', artist: 'Künstler Zwei', durationMs: 242_000 });
  });

  it('rejects a mapping that points past the last column', () => {
    expect(() => parsePlaylistFile(fixture('unknown-columns.csv'), { title: 1, artist: 9, album: null, duration: null, isrc: null })).toThrow(/does not fit/);
  });
});

describe('generic JSON exports', () => {
  it('reads a flat track array', () => {
    const text = JSON.stringify([{ title: 'One', artist: 'A', duration: '3:00' }, { name: 'Two', artists: ['B', 'C'], isrc: 'GBAAA0000001' }]);
    const { sourceType, playlists } = parsePlaylistFile({ fileName: 'mix.json', text }, null);
    expect(sourceType).toBe('json');
    expect(playlists[0]).toMatchObject({ name: 'mix', skipped: 0 });
    expect(playlists[0]!.tracks.map((t) => [t.title, t.artist, t.durationMs, t.isrc])).toEqual([
      ['One', 'A', 180_000, null],
      ['Two', 'B, C', null, 'GBAAA0000001'],
    ]);
  });

  it('reads Spotify Web API style playlist objects', () => {
    const text = JSON.stringify({
      name: 'API shaped',
      tracks: { items: [{ track: { name: 'Song', artists: [{ name: 'X' }, { name: 'Y' }], album: { name: 'LP' }, duration_ms: 200000, external_ids: { isrc: 'USAAA0000001' } } }] },
    });
    const { playlists } = parsePlaylistFile({ fileName: 'x.json', text }, null);
    expect(playlists[0]).toMatchObject({ name: 'API shaped', tracks: [{ title: 'Song', artist: 'X, Y', album: 'LP', durationMs: 200_000, isrc: 'USAAA0000001' }] });
  });
});

describe('import errors', () => {
  it('explains unsupported, malformed and empty files', () => {
    expect(() => previewPlaylistFile({ fileName: 'list.txt', text: 'x' })).toThrow(/\.csv or \.json/);
    expect(() => previewPlaylistFile({ fileName: 'bad.json', text: '{"playlists": [' })).toThrow(/could not be read/);
    expect(() => previewPlaylistFile({ fileName: 'empty.json', text: '[]' })).toThrow(/No tracks/);
    expect(() => previewPlaylistFile({ fileName: 'header.csv', text: 'Track Name,Artist\n' })).toThrow(/no track rows/);
  });
});
