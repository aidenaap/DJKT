import { stat } from 'node:fs/promises';
import { MAX_CONSECUTIVE_FAILURES } from '../../shared/constants/limits';
import { camelotOf, type KeyName } from '../../shared/constants/keys';
import type { AnalysisProgress, AnalysisResult, Track } from '../../shared/types/api';
import { bpmBounds, type AnalysisEdit, type BpmRange } from '../../shared/validation/schemas';
import type { AnalysisJob, AnalysisSource, createAnalysisRepository } from '../storage/repositories/analysis';
import type { AnalyzerInfo } from './analyzer';

interface Deps {
  analysis: ReturnType<typeof createAnalysisRepository>;
  analyzer: { ready(): Promise<AnalyzerInfo>; analyze(filePath: string, bpmRange: [number, number]): Promise<AnalysisResult> };
  /** The BPM range in Settings, read when a run starts. */
  bpmRange: () => BpmRange;
  writeTags: (filePath: string, result: AnalysisResult) => Promise<boolean>;
  onProgress: (progress: AnalysisProgress) => void;
}

/** Size and timestamp of the file now, or null when it is gone. */
async function fileStamp(filePath: string): Promise<{ size: number; mtimeMs: number } | null> {
  try {
    const s = await stat(filePath);
    return { size: s.size, mtimeMs: Math.round(s.mtimeMs) };
  } catch {
    return null;
  }
}

/** A stored result is reused while the file and the analyzer are unchanged; failures are retried. */
async function isCurrent(job: AnalysisJob, version: number): Promise<boolean> {
  const s = job.stored;
  if (!s || s.status === 'failed' || s.version !== version || s.filePath !== job.filePath) return false;
  const now = await fileStamp(job.filePath);
  return now !== null && now.size === s.size && now.mtimeMs === s.mtimeMs;
}

/** One background run at a time. Keeps as many tracks in flight as the analyzer has workers. */
export function createAnalysisRunner({ analysis, analyzer, bpmRange, writeTags, onProgress }: Deps) {
  let active: { projectId: number; controller: AbortController; latest: AnalysisProgress } | null = null;

  /** Analyzes one file, writes its tags and stores the result. Rejects with a readable message. */
  /** Set on quit: the database is closing, so results that arrive late are dropped instead of saved. */
  let quitting = false;

  async function processJob(job: AnalysisJob, version: number, range: [number, number]) {
    const before = await fileStamp(job.filePath);
    const source: AnalysisSource = { filePath: job.filePath, size: before?.size ?? -1, mtimeMs: before?.mtimeMs ?? -1, version };
    try {
      const detected = await analyzer.analyze(job.filePath, range);
      // The user's BPM and key win over a new analysis; the grid, cues and other values are refreshed.
      const result: AnalysisResult = job.userEdit
        ? { ...detected, bpm: job.userEdit.bpm, key: job.userEdit.key, camelot: camelotOf(job.userEdit.key as KeyName), lowConfidence: false, edited: true }
        : detected;
      const tagsWritten = await writeTags(job.filePath, result);
      // Writing tags changes the file; store its new stamp so the next run sees it as unchanged.
      const after = tagsWritten ? await fileStamp(job.filePath) : before;
      if (quitting) return { ok: false as const, message: 'The app is quitting.', track: null };
      return { ok: true as const, track: analysis.save(job.id, { ...source, ...after }, { result, tagsWritten }) };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error.';
      if (quitting) return { ok: false as const, message, track: null };
      return { ok: false as const, message, track: analysis.save(job.id, source, { message }) };
    }
  }

  async function run(projectId: number, queue: AnalysisJob[], workers: number, version: number, range: [number, number], controller: AbortController): Promise<void> {
    let progress: AnalysisProgress = { projectId, state: 'running', done: 0, total: queue.length, currentTrackId: null, track: null, message: null };
    const emit = (patch: Partial<AnalysisProgress>) => {
      progress = { ...progress, ...patch };
      if (active) active.latest = progress;
      onProgress(progress);
    };
    let next = 0;
    let consecutiveFailures = 0;
    let stopMessage: string | null = null;

    // Each lane takes the next track until the queue is empty, the run is cancelled or it is stopped.
    const lane = async () => {
      while (next < queue.length && !controller.signal.aborted && stopMessage === null) {
        const job = queue[next++]!;
        emit({ currentTrackId: job.id, track: null });
        const outcome = await processJob(job, version, range);
        consecutiveFailures = outcome.ok ? 0 : consecutiveFailures + 1;
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES && !outcome.ok) {
          stopMessage = `Stopped after ${MAX_CONSECUTIVE_FAILURES} tracks in a row failed. ${outcome.message}`;
        }
        emit({ done: progress.done + 1, track: outcome.track });
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, lane));
      if (controller.signal.aborted) emit({ state: 'cancelled', currentTrackId: null, track: null });
      else if (stopMessage) emit({ state: 'stopped', currentTrackId: null, track: null, message: stopMessage });
      else emit({ state: 'finished', currentTrackId: null, track: null });
    } finally {
      active = null;
    }
  }

  return {
    /** Starts the analyzer if needed and resolves with the number of tracks queued: new, changed or failed ones. */
    async start(projectId: number): Promise<number> {
      if (active) throw new Error('Analysis is already running. Cancel it or wait for it to finish.');
      const info = await analyzer.ready();
      const range = bpmBounds(bpmRange());
      // The stored version includes the range's minimum, so changing the range re-analyzes tracks (user edits are kept).
      const version = info.version * 1000 + range[0];
      const jobs = analysis.jobs(projectId);
      const current = await Promise.all(jobs.map((job) => isCurrent(job, version)));
      const queue = jobs.filter((_, i) => !current[i]);
      if (active) throw new Error('Analysis is already running. Cancel it or wait for it to finish.');
      if (queue.length === 0) return 0;
      const controller = new AbortController();
      active = { projectId, controller, latest: { projectId, state: 'running', done: 0, total: queue.length, currentTrackId: null, track: null, message: null } };
      void run(projectId, queue, info.workers, version, range, controller);
      return queue.length;
    },
    /** On quit, before the analyzer stops and the database closes: ends the run and saves nothing more. */
    quit(): void {
      quitting = true;
      active?.controller.abort();
    },
    /** Tracks already sent to the analyzer finish; no new ones start. */
    cancel(projectId: number): void {
      if (active?.projectId === projectId) active.controller.abort();
    },
    /**
     * Saves the user's BPM and key, or confirms the analyzer's, and clears Check. The grid's first beat and downbeat
     * are kept. MP3 tags are rewritten and the new file stamp stored, so the next run does not analyze it again.
     */
    async edit({ trackId, bpm, key }: AnalysisEdit): Promise<Track> {
      if (active) throw new Error('Wait for analysis to finish, then try again.');
      const stored = analysis.stored(trackId);
      if (!stored) throw new Error('Analyze this track first.');
      const result: AnalysisResult = { ...stored.result, bpm: Math.round(bpm * 100) / 100, key, camelot: camelotOf(key), lowConfidence: false, edited: true };
      const tagsWritten = await writeTags(stored.filePath, result);
      const after = tagsWritten ? await fileStamp(stored.filePath) : null;
      const track = analysis.save(trackId, { ...stored, ...after }, { result, tagsWritten });
      if (!track) throw new Error('This track no longer exists. Reopen the project.');
      return track;
    },
    current(projectId: number): AnalysisProgress | null {
      return active?.projectId === projectId ? { ...active.latest, track: null } : null;
    },
  };
}
