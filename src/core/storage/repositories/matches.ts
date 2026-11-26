import type { Database } from '../database';
import type { ScoredCandidate } from '../../matching/types';
import type { MatchQuery } from '../../matching/types';
import type { AutoStatus } from '../../matching/scoring';
import { VERSION_LABELS } from '../../matching/version-detection';
import type { Candidate, Track } from '../../../shared/types/api';
import type { MatchStart } from '../../../shared/validation/schemas';
import type { createTracksRepository } from './tracks';

interface CandidateRow {
  id: number;
  provider: string;
  title: string;
  artist: string;
  album: string | null;
  duration_ms: number | null;
  release_year: number | null;
  version_label: string | null;
  source_url: string;
  score: number;
  score_reasons_json: string;
  selected: number;
}

/** Match results and the user's manual decisions. A manual decision is never overwritten by an automatic run. */
export function createMatchesRepository(db: Database, tracks: ReturnType<typeof createTracksRepository>) {
  function transaction<T>(fn: () => T): T {
    db.exec('BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const mustGet = (trackId: number): Track => {
    const track = tracks.get(trackId);
    if (!track) throw new Error('This track no longer exists. Reopen the project.');
    return track;
  };

  return {
    tracksToMatch(projectId: number, scope: MatchStart['scope']): ({ id: number } & MatchQuery)[] {
      const filter = scope === 'unmatched' ? "AND match_status IN ('pending', 'failed')" : '';
      return db
        .prepare(
          `SELECT id, title, artist, album, duration_ms AS durationMs, isrc FROM tracks
           WHERE project_id = ? AND match_manual = 0 ${filter} ORDER BY position`,
        )
        .all(projectId) as unknown as ({ id: number } & MatchQuery)[];
    },

    /** Stores an automatic result. Returns null, changing nothing, if the user decided this track meanwhile. */
    saveAutomatic(trackId: number, status: AutoStatus, ranked: ScoredCandidate[]): Track | null {
      return transaction(() => {
        const row = db.prepare('SELECT match_manual FROM tracks WHERE id = ?').get(trackId) as { match_manual: number } | undefined;
        if (!row || row.match_manual === 1) return null;
        const now = new Date().toISOString();
        db.prepare('UPDATE tracks SET selected_candidate_id = NULL WHERE id = ?').run(trackId);
        db.prepare('DELETE FROM candidates WHERE track_id = ?').run(trackId);
        const insert = db.prepare(
          `INSERT INTO candidates (track_id, rank, provider, provider_item_id, title, artist, album, duration_ms, release_year,
             version_label, source_url, score, score_reasons_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        );
        const ids = ranked.map((c, i) => {
          const label = c.versionTags.map((t) => VERSION_LABELS[t]).join(', ') || null;
          const r = insert.get(trackId, i, c.provider, c.providerItemId, c.title, c.artist, c.album, c.durationMs, c.releaseYear,
            label, c.sourceUrl, c.score, JSON.stringify(c.reasons), now) as { id: number };
          return r.id;
        });
        const selected = status === 'unavailable' ? null : (ids[0] ?? null);
        db.prepare(
          `UPDATE tracks SET match_status = ?, auto_status = ?, selected_candidate_id = ?, match_message = NULL, matched_at = ? WHERE id = ?`,
        ).run(status, status, selected, now, trackId);
        return mustGet(trackId);
      });
    },

    markFailed(trackId: number, message: string): Track | null {
      const result = db
        .prepare("UPDATE tracks SET match_status = 'failed', match_message = ? WHERE id = ? AND match_manual = 0")
        .run(message, trackId);
      return result.changes ? mustGet(trackId) : null;
    },

    listCandidates(trackId: number): Candidate[] {
      const rows = db
        .prepare(
          `SELECT c.id, c.provider, c.title, c.artist, c.album, c.duration_ms, c.release_year, c.version_label, c.source_url,
                  c.score, c.score_reasons_json, (c.id = t.selected_candidate_id) AS selected
           FROM candidates c JOIN tracks t ON t.id = c.track_id WHERE c.track_id = ? ORDER BY c.rank`,
        )
        .all(trackId) as unknown as CandidateRow[];
      return rows.map((r) => ({
        id: r.id,
        provider: r.provider,
        title: r.title,
        artist: r.artist,
        album: r.album,
        durationMs: r.duration_ms,
        releaseYear: r.release_year,
        versionLabel: r.version_label,
        sourceUrl: r.source_url,
        score: r.score,
        reasons: JSON.parse(r.score_reasons_json),
        selected: r.selected === 1,
      }));
    },

    select(trackId: number, candidateId: number): Track {
      const result = db
        .prepare(
          `UPDATE tracks SET match_status = 'confirmed', match_manual = 1, selected_candidate_id = ?, match_message = NULL
           WHERE id = ? AND EXISTS (SELECT 1 FROM candidates WHERE id = ? AND track_id = ?)`,
        )
        .run(candidateId, trackId, candidateId, trackId);
      if (result.changes === 0) throw new Error('That candidate is no longer available. Reopen the match details.');
      return mustGet(trackId);
    },

    markUnavailable(trackId: number): Track {
      db.prepare(
        "UPDATE tracks SET match_status = 'unavailable', match_manual = 1, selected_candidate_id = NULL, match_message = NULL WHERE id = ?",
      ).run(trackId);
      return mustGet(trackId);
    },

    /** Restores the last automatic result, or "pending" if the track was never searched. */
    reset(trackId: number): Track {
      db.prepare(
        `UPDATE tracks SET match_manual = 0, match_status = COALESCE(auto_status, 'pending'),
           selected_candidate_id = CASE WHEN auto_status IS NULL OR auto_status = 'unavailable' THEN NULL
             ELSE (SELECT id FROM candidates WHERE track_id = tracks.id ORDER BY rank LIMIT 1) END
         WHERE id = ?`,
      ).run(trackId);
      return mustGet(trackId);
    },
  };
}
