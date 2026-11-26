import type { ImportPreview } from '../../shared/types/api';
import type { ColumnMapping, ImportFile } from '../../shared/validation/schemas';
import { detectCsvMapping, importCsv } from './importers/csv-export';
import { importJsonExport } from './importers/json-export';
import { importSpotifyAccountExport, isSpotifyAccountExport } from './importers/spotify-account-export';
import { parseCsv } from './parsers/csv';
import { ImportError, type ParsedFile } from './types';

type Outcome = ParsedFile | { needsMapping: true; headers: string[]; sampleRows: string[][] };

/** Detects the format and parses the file. CSV files without recognizable columns need a mapping. */
function read({ fileName, text }: ImportFile, mapping: ColumnMapping | null): Outcome {
  const extension = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase();
  const baseName = fileName.replace(/\.[^.]+$/, '');

  if (extension === 'json') {
    let json: unknown;
    try {
      json = JSON.parse(text.replace(/^﻿/, ''));
    } catch {
      throw new ImportError('This JSON file could not be read. Check that it is a complete, unedited export.');
    }
    if (isSpotifyAccountExport(json)) return { sourceType: 'spotify-account-export', playlists: importSpotifyAccountExport(json) };
    return { sourceType: 'json', playlists: importJsonExport(json, baseName) };
  }

  if (extension === 'csv' || extension === 'tsv') {
    const [headers, ...rows] = parseCsv(text);
    if (!headers || rows.length === 0) throw new ImportError('This CSV file has no track rows.');
    const resolved = mapping ?? detectCsvMapping(headers);
    if (!resolved) return { needsMapping: true, headers, sampleRows: rows.slice(0, 3) };
    return { sourceType: 'csv', playlists: [importCsv(headers, rows, resolved, baseName)] };
  }

  throw new ImportError('Choose a .csv or .json playlist export. Other file types are not supported yet.');
}

function withTracks(parsed: ParsedFile): ParsedFile {
  const playlists = parsed.playlists.filter((p) => p.tracks.length > 0);
  if (playlists.length === 0) throw new ImportError('No tracks were found in this file. Check that it is a playlist export.');
  return { ...parsed, playlists };
}

export function previewPlaylistFile(file: ImportFile): ImportPreview {
  const outcome = read(file, null);
  if ('needsMapping' in outcome) return { status: 'needs-mapping', headers: outcome.headers, sampleRows: outcome.sampleRows };
  const { sourceType, playlists } = withTracks(outcome);
  return {
    status: 'ready',
    sourceType,
    playlists: playlists.map((p) => ({ name: p.name, trackCount: p.tracks.length, skipped: p.skipped })),
  };
}

export function parsePlaylistFile(file: ImportFile, mapping: ColumnMapping | null): ParsedFile {
  const outcome = read(file, mapping);
  if ('needsMapping' in outcome) throw new ImportError('Choose which columns hold the track title and artist.');
  return withTracks(outcome);
}
