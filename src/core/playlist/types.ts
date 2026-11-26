import type { SourceType } from '../../shared/types/api';

/** Normalized track every importer produces. A future Spotify API adapter feeds the same shape. */
export interface ImportedTrack {
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  isrc: string | null;
  /** Source-specific identifiers kept for later matching, e.g. a Spotify track URI. */
  sourceMetadata: Record<string, string>;
}

/** Tracks are in playlist order; position is the index + 1. */
export interface ParsedPlaylist {
  name: string;
  tracks: ImportedTrack[];
  /** Entries that are not importable tracks (podcast episodes, local files, rows without a title). */
  skipped: number;
}

export interface ParsedFile {
  sourceType: SourceType;
  playlists: ParsedPlaylist[];
}

/** An expected, user-facing import failure. Its message is shown as-is. */
export class ImportError extends Error {}
