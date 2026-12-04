import type { Database } from '../database';
import type { MatchQuery } from '../../matching/types';
import type { DownloadStatus, ScoreReason, Track } from '../../../shared/types/api';
import type { createTracksRepository } from './tracks';

/** The YouTube video chosen for a track, as stored. */
export interface VideoSource {
  videoId: string;
  title: string;
  artist: string;
  durationMs: number | null;
  score: number;
  reasons: ScoreReason[];
  url: string;
}

/** One row per track: its YouTube source, the download outcome and the saved file. */
export function createDownloadsRepository(db: Database, tracks: ReturnType<typeof createTracksRepository>) {
  const mustGet = (trackId: number): Track => {
    const track = tracks.get(trackId);
    if (!track) throw new Error('This track no longer exists. Reopen the project.');
    return track;
  };

  return {
    /** Tracks never tried, or whose search or download failed, in playlist order. */
    tracksToDownload(projectId: number): ({ id: number } & MatchQuery)[] {
      return db
        .prepare(
          `SELECT t.id, t.title, t.artist, t.album, t.duration_ms AS durationMs, t.isrc FROM tracks t
           LEFT JOIN audio_downloads d ON d.track_id = t.id
           WHERE t.project_id = ? AND (d.track_id IS NULL OR d.status = 'failed') ORDER BY t.position`,
        )
        .all(projectId) as unknown as ({ id: number } & MatchQuery)[];
    },

    /** A single track of this project, for a download the user asked for in match details. */
    track(projectId: number, trackId: number): ({ id: number } & MatchQuery) | null {
      const row = db
        .prepare('SELECT id, title, artist, album, duration_ms AS durationMs, isrc FROM tracks WHERE id = ? AND project_id = ?')
        .get(trackId, projectId) as unknown as ({ id: number } & MatchQuery) | undefined;
      return row ?? null;
    },

    source(trackId: number): VideoSource | null {
      const row = db
        .prepare('SELECT video_id, title, artist, duration_ms, score, score_reasons_json, source_url FROM audio_downloads WHERE track_id = ? AND video_id IS NOT NULL')
        .get(trackId) as
        | { video_id: string; title: string; artist: string; duration_ms: number | null; score: number; score_reasons_json: string; source_url: string }
        | undefined;
      if (!row) return null;
      return {
        videoId: row.video_id,
        title: row.title,
        artist: row.artist,
        durationMs: row.duration_ms,
        score: row.score,
        reasons: JSON.parse(row.score_reasons_json),
        url: row.source_url,
      };
    },

    /** Replaces the track's row. Returns null if the track was deleted meanwhile (playlist replaced). */
    save(trackId: number, status: DownloadStatus, source: VideoSource | null, extra: { filePath?: string; message?: string } = {}): Track | null {
      if (!tracks.get(trackId)) return null;
      db.prepare(
        `INSERT OR REPLACE INTO audio_downloads (track_id, status, video_id, title, artist, duration_ms, score, score_reasons_json,
           source_url, file_path, message, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        trackId,
        status,
        source?.videoId ?? null,
        source?.title ?? null,
        source?.artist ?? null,
        source?.durationMs ?? null,
        source?.score ?? null,
        source ? JSON.stringify(source.reasons) : null,
        source?.url ?? null,
        extra.filePath ?? null,
        extra.message ?? null,
        new Date().toISOString(),
      );
      return mustGet(trackId);
    },

    filePath(trackId: number): string | null {
      const row = db.prepare("SELECT file_path FROM audio_downloads WHERE track_id = ? AND status = 'done'").get(trackId) as { file_path: string | null } | undefined;
      return row?.file_path ?? null;
    },
  };
}
