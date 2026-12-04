import type { Database } from '../database';
import type { CuePoint, Track } from '../../../shared/types/api';
import type { createTracksRepository } from './tracks';

/** The user's cues, one row per track, kept apart from the analysis so re-analysis never replaces them. */
export function createCuesRepository(db: Database, tracks: ReturnType<typeof createTracksRepository>) {
  const existing = (trackId: number): Track => {
    const track = tracks.get(trackId);
    if (!track) throw new Error('This track no longer exists. Reopen the project.');
    return track;
  };
  return {
    /** Saves the cues and where bar 1 is (null: the analyzer's first downbeat). */
    save(trackId: number, points: CuePoint[], downbeatSec: number | null = null): Track {
      existing(trackId);
      const sorted = [...points].sort((a, b) => a.startSec - b.startSec);
      db.prepare('INSERT OR REPLACE INTO track_cues (track_id, cues_json, downbeat_sec, updated_at) VALUES (?, ?, ?, ?)').run(
        trackId,
        JSON.stringify(sorted),
        downbeatSec,
        new Date().toISOString(),
      );
      return existing(trackId);
    },
    clear(trackId: number): Track {
      db.prepare('DELETE FROM track_cues WHERE track_id = ?').run(trackId);
      return existing(trackId);
    },
  };
}
