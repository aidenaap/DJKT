import type { Database } from '../database';
import type { ImportedTrack } from '../../playlist/types';
import type { SourceType, Track } from '../../../shared/types/api';

interface TrackRow {
  id: number;
  position: number;
  title: string;
  artist: string;
  album: string | null;
  duration_ms: number | null;
  isrc: string | null;
}

const toTrack = (r: TrackRow): Track => ({
  id: r.id,
  position: r.position,
  title: r.title,
  artist: r.artist,
  album: r.album,
  durationMs: r.duration_ms,
  isrc: r.isrc,
});

export function createTracksRepository(db: Database) {
  function listByProject(projectId: number): Track[] {
    const rows = db
      .prepare('SELECT id, position, title, artist, album, duration_ms, isrc FROM tracks WHERE project_id = ? ORDER BY position')
      .all(projectId) as unknown as TrackRow[];
    return rows.map(toTrack);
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

  return { listByProject, replaceForProject };
}
