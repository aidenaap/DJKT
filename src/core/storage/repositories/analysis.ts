import type { Database } from '../database';
import type { AnalysisResult, Track, TrackAnalysis } from '../../../shared/types/api';
import type { createTracksRepository } from './tracks';

/** What a stored result was computed from. A different file, size, timestamp or analyzer version means analyze again. */
export interface AnalysisSource {
  filePath: string;
  size: number;
  mtimeMs: number;
  version: number;
}

export interface AnalysisJob {
  id: number;
  filePath: string;
  stored: (AnalysisSource & { status: TrackAnalysis['status'] }) | null;
}

/** One row per track: the analysis result of its downloaded file, and whether tags were written. */
export function createAnalysisRepository(db: Database, tracks: ReturnType<typeof createTracksRepository>) {
  return {
    /** Downloaded tracks of the project in playlist order, with the source of any stored result. */
    jobs(projectId: number): AnalysisJob[] {
      const rows = db
        .prepare(
          `SELECT t.id, d.file_path, a.status, a.file_path AS a_file, a.file_size, a.file_mtime_ms, a.analyzer_version FROM tracks t
           JOIN audio_downloads d ON d.track_id = t.id AND d.status = 'done' AND d.file_path IS NOT NULL
           LEFT JOIN track_analysis a ON a.track_id = t.id
           WHERE t.project_id = ? ORDER BY t.position`,
        )
        .all(projectId) as {
        id: number;
        file_path: string;
        status: TrackAnalysis['status'] | null;
        a_file: string | null;
        file_size: number | null;
        file_mtime_ms: number | null;
        analyzer_version: number | null;
      }[];
      return rows.map((r) => ({
        id: r.id,
        filePath: r.file_path,
        stored:
          r.status === null
            ? null
            : { status: r.status, filePath: r.a_file ?? '', size: r.file_size ?? -1, mtimeMs: r.file_mtime_ms ?? -1, version: r.analyzer_version ?? -1 },
      }));
    },

    /** Replaces the track's row. Returns null if the track was deleted meanwhile (playlist replaced). */
    save(trackId: number, source: AnalysisSource, outcome: { result: AnalysisResult; tagsWritten: boolean } | { message: string }): Track | null {
      if (!tracks.get(trackId)) return null;
      const result = 'result' in outcome ? outcome.result : null;
      db.prepare(
        `INSERT OR REPLACE INTO track_analysis (track_id, status, file_path, file_size, file_mtime_ms, analyzer_version, result_json,
           low_confidence, tags_written, message, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        trackId,
        result ? 'done' : 'failed',
        source.filePath,
        source.size,
        Math.round(source.mtimeMs),
        source.version,
        result ? JSON.stringify(result) : null,
        result?.lowConfidence ? 1 : 0,
        'tagsWritten' in outcome && outcome.tagsWritten ? 1 : 0,
        'message' in outcome ? outcome.message : null,
        new Date().toISOString(),
      );
      return tracks.get(trackId);
    },
  };
}
