import { MAX_CONSECUTIVE_FAILURES } from '../../shared/constants/limits';
import type { DownloadProgress, Track } from '../../shared/types/api';
import type { DownloadStart } from '../../shared/validation/schemas';
import { matchTrack } from '../matching/match-track';
import type { AutoStatus, Thresholds } from '../matching/scoring';
import type { MatchQuery } from '../matching/types';
import type { SearchProvider } from '../providers/search/types';
import type { createDownloadsRepository, VideoSource } from '../storage/repositories/downloads';
import { VIDEO_ID } from '../providers/search/youtube';
import { safeFileName } from './yt-dlp';

/** Results the runner downloads by itself. Anything else waits for the user in match details. */
const AUTO_DOWNLOAD = new Set<AutoStatus>(['high', 'review']);

interface Deps {
  downloads: ReturnType<typeof createDownloadsRepository>;
  provider: SearchProvider;
  thresholds: () => Thresholds;
  /** Folder for this project's files. Throws with a readable message when no library folder is set. */
  outputFolder: (projectId: number) => string;
  download: (videoId: string, folder: string, fileStem: string, signal: AbortSignal) => Promise<string>;
  onProgress: (progress: DownloadProgress) => void;
}

type QueueItem = { id: number } & MatchQuery;

/** One background run at a time: search YouTube, score with the matcher, then download the audio of good matches. */
export function createDownloadRunner({ downloads, provider, thresholds, outputFolder, download, onProgress }: Deps) {
  let active: { projectId: number; controller: AbortController; latest: DownloadProgress } | null = null;

  /**
   * Searches (unless a stored source is forced), then downloads a good match. Returns the updated track.
   * attempt.source is set as soon as a video is chosen, so a failed download still keeps it.
   */
  async function processTrack(
    item: QueueItem,
    forced: boolean,
    limits: Thresholds,
    folder: string,
    signal: AbortSignal,
    attempt: { source: VideoSource | null },
  ): Promise<Track | null> {
    const { id, ...query } = item;
    attempt.source = forced ? downloads.source(id) : null;
    if (!attempt.source) {
      const result = await matchTrack(query, provider, limits, signal);
      const best = result.candidates.find((c) => c.plausible);
      if (result.status === 'unavailable' || !best || !VIDEO_ID.test(best.providerItemId)) return downloads.save(id, 'not-found', null);
      attempt.source = {
        videoId: best.providerItemId,
        title: best.title,
        artist: best.artist,
        durationMs: best.durationMs,
        score: best.score,
        reasons: best.reasons,
        url: best.sourceUrl,
      };
      if (!AUTO_DOWNLOAD.has(result.status)) return downloads.save(id, 'needs-review', attempt.source);
    }
    const filePath = await download(attempt.source.videoId, folder, safeFileName(`${item.artist} - ${item.title}`), signal);
    return downloads.save(id, 'done', attempt.source, { filePath });
  }

  async function run(projectId: number, folder: string, queue: QueueItem[], forced: boolean, controller: AbortController): Promise<void> {
    const limits = thresholds();
    let consecutiveFailures = 0;
    let progress: DownloadProgress = { projectId, state: 'running', done: 0, total: queue.length, currentTrackId: null, track: null, message: null };
    const emit = (patch: Partial<DownloadProgress>) => {
      progress = { ...progress, ...patch };
      if (active) active.latest = progress;
      onProgress(progress);
    };

    try {
      for (const item of queue) {
        emit({ currentTrackId: item.id, track: null });
        const attempt: { source: VideoSource | null } = { source: null };
        try {
          const track = await processTrack(item, forced, limits, folder, controller.signal, attempt);
          consecutiveFailures = 0;
          emit({ done: progress.done + 1, track });
        } catch (error) {
          if (controller.signal.aborted) return emit({ state: 'cancelled', currentTrackId: null, track: null });
          const reason = error instanceof Error ? error.message : 'Unknown error.';
          emit({ done: progress.done + 1, track: downloads.save(item.id, 'failed', attempt.source, { message: reason }) });
          if (++consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            return emit({
              state: 'stopped',
              currentTrackId: null,
              track: null,
              message: `Stopped after ${MAX_CONSECUTIVE_FAILURES} tracks in a row failed. ${reason}`,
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
    /** Returns the number of tracks queued. With trackId, downloads that track's stored source even if it scored low. */
    start({ projectId, trackId }: DownloadStart): number {
      if (active) throw new Error('Downloads are already running. Cancel them or wait for them to finish.');
      const folder = outputFolder(projectId);
      const single = trackId === undefined ? null : downloads.track(projectId, trackId);
      if (trackId !== undefined && !single) throw new Error('This track no longer exists. Reopen the project.');
      const queue = single ? [single] : downloads.tracksToDownload(projectId);
      if (queue.length === 0) return 0;
      const controller = new AbortController();
      active = { projectId, controller, latest: { projectId, state: 'running', done: 0, total: queue.length, currentTrackId: null, track: null, message: null } };
      void run(projectId, folder, queue, single !== null, controller);
      return queue.length;
    },
    cancel(projectId: number): void {
      if (active?.projectId === projectId) active.controller.abort();
    },
    current(projectId: number): DownloadProgress | null {
      return active?.projectId === projectId ? { ...active.latest, track: null } : null;
    },
  };
}
