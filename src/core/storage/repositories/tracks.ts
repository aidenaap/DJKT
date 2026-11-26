import type { Database } from '../database';
import type { ImportedTrack } from '../../playlist/types';
import type { MatchStatus, SourceType, Track } from '../../../shared/types/api';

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
}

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
});

const SELECT_TRACK = `
  SELECT t.id, t.position, t.title, t.artist, t.album, t.duration_ms, t.isrc, t.match_status, t.match_manual, t.match_message,
         c.title AS c_title, c.artist AS c_artist, c.score AS c_score, c.source_url AS c_url
  FROM tracks t LEFT JOIN candidates c ON c.id = t.selected_candidate_id`;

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
