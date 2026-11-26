import { MAX_CONSECUTIVE_FAILURES } from '../../shared/constants/limits';
import type { MatchProgress } from '../../shared/types/api';
import type { MatchStart } from '../../shared/validation/schemas';
import type { SearchProvider } from '../providers/search/types';
import type { createMatchesRepository } from '../storage/repositories/matches';
import { matchTrack } from './match-track';
import type { Thresholds } from './scoring';

interface Deps {
  matches: ReturnType<typeof createMatchesRepository>;
  provider: SearchProvider;
  thresholds: () => Thresholds;
  onProgress: (progress: MatchProgress) => void;
}

/** One background run at a time. Tracks are searched in playlist order; one failure never stops the playlist. */
export function createMatchRunner({ matches, provider, thresholds, onProgress }: Deps) {
  let active: { projectId: number; controller: AbortController; latest: MatchProgress } | null = null;

  async function run(projectId: number, queue: ReturnType<typeof matches.tracksToMatch>, controller: AbortController): Promise<void> {
    const limits = thresholds();
    let consecutiveFailures = 0;
    let progress: MatchProgress = { projectId, state: 'running', done: 0, total: queue.length, currentTrackId: null, track: null, message: null };
    const emit = (patch: Partial<MatchProgress>) => {
      progress = { ...progress, ...patch };
      if (active) active.latest = progress;
      onProgress(progress);
    };

    try {
      for (const { id, ...query } of queue) {
        emit({ currentTrackId: id, track: null });
        try {
          const result = await matchTrack(query, provider, limits, controller.signal);
          consecutiveFailures = 0;
          emit({ done: progress.done + 1, track: matches.saveAutomatic(id, result.status, result.candidates) });
        } catch (error) {
          if (controller.signal.aborted) return emit({ state: 'cancelled', currentTrackId: null, track: null });
          const reason = error instanceof Error ? error.message : 'Unknown error.';
          const message = `Could not search ${provider.label}. ${reason}`;
          emit({ done: progress.done + 1, track: matches.markFailed(id, message) });
          if (++consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            return emit({
              state: 'stopped',
              currentTrackId: null,
              track: null,
              message: `Stopped after ${MAX_CONSECUTIVE_FAILURES} tracks in a row could not reach ${provider.label}. ${reason} Check your connection, then run matching again.`,
            });
          }
        }
      }
      emit({ state: 'finished', currentTrackId: null, track: null });
    } finally {
      active = null;
    }
  }

  return {
    /** Returns the number of tracks queued. Throws if a run is already going. */
    start({ projectId, scope }: MatchStart): number {
      if (active) throw new Error('Matching is already running. Cancel it or wait for it to finish.');
      const queue = matches.tracksToMatch(projectId, scope);
      if (queue.length === 0) return 0;
      const controller = new AbortController();
      active = { projectId, controller, latest: { projectId, state: 'running', done: 0, total: queue.length, currentTrackId: null, track: null, message: null } };
      void run(projectId, queue, controller);
      return queue.length;
    },
    cancel(projectId: number): void {
      if (active?.projectId === projectId) active.controller.abort();
    },
    current(projectId: number): MatchProgress | null {
      return active?.projectId === projectId ? { ...active.latest, track: null } : null;
    },
  };
}
