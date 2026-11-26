import type { ColumnMapping } from '../../../shared/validation/schemas';
import { cleanText, parseDuration, parseIsrc } from '../normalizers/fields';
import { ImportError, type ImportedTrack, type ParsedPlaylist } from '../types';

/** Header names (lowercase, letters and digits only) used by Exportify, TuneMyMusic and similar tools. */
const ALIASES: Record<keyof ColumnMapping, string[]> = {
  title: ['trackname', 'title', 'track', 'song', 'songname', 'songtitle', 'tracktitle', 'name'],
  artist: ['artistnames', 'artistname', 'artist', 'artists', 'performer'],
  album: ['albumname', 'album', 'albumtitle'],
  duration: ['trackdurationms', 'durationms', 'duration', 'length', 'time', 'tracklength'],
  isrc: ['isrc'],
};

const key = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Returns a mapping when title and artist columns are recognized, otherwise null (the user maps them). */
export function detectCsvMapping(headers: string[]): ColumnMapping | null {
  const keys = headers.map(key);
  const find = (field: keyof ColumnMapping) => {
    for (const alias of ALIASES[field]) {
      const index = keys.indexOf(alias);
      if (index !== -1) return index;
    }
    return null;
  };
  const title = find('title');
  const artist = find('artist');
  if (title === null || artist === null || title === artist) return null;
  return { title, artist, album: find('album'), duration: find('duration'), isrc: find('isrc') };
}

/** Converts data rows (header excluded) to a playlist using the given column mapping. */
export function importCsv(headers: string[], rows: string[][], mapping: ColumnMapping, name: string): ParsedPlaylist {
  const columns = [mapping.title, mapping.artist, mapping.album, mapping.duration, mapping.isrc];
  if (columns.some((c) => c !== null && c >= headers.length)) throw new ImportError('The column mapping does not fit this file.');
  const durationInMs = mapping.duration !== null && /ms|milli/i.test(headers[mapping.duration] ?? '');
  const cell = (row: string[], index: number | null) => (index === null ? null : row[index]);

  const tracks: ImportedTrack[] = [];
  for (const row of rows) {
    const title = cleanText(cell(row, mapping.title));
    if (title === null) continue;
    tracks.push({
      title,
      artist: cleanText(cell(row, mapping.artist)) ?? '',
      album: cleanText(cell(row, mapping.album)),
      durationMs: parseDuration(cell(row, mapping.duration), durationInMs),
      isrc: parseIsrc(cell(row, mapping.isrc)),
      sourceMetadata: {},
    });
  }
  return { name, tracks, skipped: rows.length - tracks.length };
}
