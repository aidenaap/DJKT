import type { Database } from '../database';
import type { ImportedTrack } from '../../playlist/types';
import { normalizeCues } from '../../cues/user-cues';
import type { AnalysisResult, CuePoint, DownloadStatus, MatchStatus, SourceType, Track, TrackAnalysis } from '../../../shared/types/api';

interface TrackRow {
  id: number;
  position: number;
  title: string;
  artist: string;
  album: string | null;
  duration_ms: number | null;
  isrc: string | null;
  match_status: MatchStatus;
  match_manual: number;
  match_message: string | null;
  c_title: string | null;
  c_artist: string | null;
  c_score: number | null;
  c_url: string | null;
  d_status: DownloadStatus | null;
  d_title: string | null;
  d_artist: string | null;
  d_duration: number | null;
  d_score: number | null;
  d_reasons: string | null;
  d_url: string | null;
  d_file: string | null;
  d_message: string | null;
  a_status: TrackAnalysis['status'] | null;
  a_result: string | null;
  a_tags: number | null;
  a_message: string | null;
  u_cues: string | null;
  u_downbeat: number | null;
}

const withCues = (result: AnalysisResult): AnalysisResult =>
  result.cues ? { ...result, cues: { ...result.cues, points: normalizeCues(result.cues.points) } } : result;

const toTrack = (r: TrackRow): Track => ({
  id: r.id,
  position: r.position,
  title: r.title,
  artist: r.artist,
  album: r.album,
  durationMs: r.duration_ms,
  isrc: r.isrc,
  matchStatus: r.match_status,
  matchManual: r.match_manual === 1,
  matchMessage: r.match_message,
  bestCandidate:
    r.c_title === null ? null : { title: r.c_title, artist: r.c_artist ?? '', score: r.c_score ?? 0, sourceUrl: r.c_url ?? '' },
  download:
    r.d_status === null
      ? null
      : {
          status: r.d_status,
          source:
            r.d_url === null
              ? null
              : { title: r.d_title ?? '', artist: r.d_artist ?? '', durationMs: r.d_duration, score: r.d_score ?? 0, reasons: JSON.parse(r.d_reasons ?? '[]'), url: r.d_url },
          filePath: r.d_file,
          message: r.d_message,
        },
  analysis:
    r.a_status === null
      ? null
      : { status: r.a_status, result: r.a_result === null ? null : withCues(JSON.parse(r.a_result) as AnalysisResult), tagsWritten: r.a_tags === 1, message: r.a_message },
  userCues: r.u_cues === null ? null : normalizeCues(JSON.parse(r.u_cues) as CuePoint[]),
  userDownbeatSec: r.u_downbeat,
});

const SELECT_TRACK = `
  SELECT t.id, t.position, t.title, t.artist, t.album, t.duration_ms, t.isrc, t.match_status, t.match_manual, t.match_message,
         c.title AS c_title, c.artist AS c_artist, c.score AS c_score, c.source_url AS c_url,
         d.status AS d_status, d.title AS d_title, d.artist AS d_artist, d.duration_ms AS d_duration, d.score AS d_score,
         d.score_reasons_json AS d_reasons, d.source_url AS d_url, d.file_path AS d_file, d.message AS d_message,
         a.status AS a_status, a.result_json AS a_result, a.tags_written AS a_tags, a.message AS a_message,
         u.cues_json AS u_cues, u.downbeat_sec AS u_downbeat
  FROM tracks t LEFT JOIN candidates c ON c.id = t.selected_candidate_id
  LEFT JOIN audio_downloads d ON d.track_id = t.id
  LEFT JOIN track_analysis a ON a.track_id = t.id
  LEFT JOIN track_cues u ON u.track_id = t.id`;

export function createTracksRepository(db: Database) {
  function listByProject(projectId: number): Track[] {
    const rows = db.prepare(`${SELECT_TRACK} WHERE t.project_id = ? ORDER BY t.position`).all(projectId) as unknown as TrackRow[];
    return rows.map(toTrack);
  }

  function get(trackId: number): Track | null {
    const row = db.prepare(`${SELECT_TRACK} WHERE t.id = ?`).get(trackId) as unknown as TrackRow | undefined;
    return row ? toTrack(row) : null;
  }

  /** Replaces the project's playlist in one transaction, keeping file order as position 1..n. */
  function replaceForProject(projectId: number, sourceType: SourceType, tracks: ImportedTrack[]): Track[] {
    const now = new Date().toISOString();
    const insert = db.prepare(
      `INSERT INTO tracks (project_id, position, title, artist, album, duration_ms, isrc, source_metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    db.exec('BEGIN');
    try {
      const updated = db
        .prepare('UPDATE projects SET source_type = ?, updated_at = ? WHERE id = ?')
        .run(sourceType, now, projectId);
      if (updated.changes === 0) throw new Error('This project no longer exists.');
      db.prepare('DELETE FROM tracks WHERE project_id = ?').run(projectId);
      tracks.forEach((t, i) =>
        insert.run(projectId, i + 1, t.title, t.artist, t.album, t.durationMs, t.isrc, JSON.stringify(t.sourceMetadata), now),
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return listByProject(projectId);
  }

  return { listByProject, get, replaceForProject };
}
