import type { ColumnMapping, DownloadStart, FolderPurpose, ImportCommit, ImportFile, MatchStart, SelectCandidate, Settings, SettingsPatch } from '../validation/schemas';

export interface Project {
  id: number;
  name: string;
  sourceType: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Track {
  id: number;
  position: number;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  isrc: string | null;
  matchStatus: MatchStatus;
  /** True once the user chose a candidate or marked the track unavailable. Re-runs leave these tracks alone. */
  matchManual: boolean;
  matchMessage: string | null;
  bestCandidate: { title: string; artist: string; score: number; sourceUrl: string } | null;
  /** YouTube source and download outcome. Null until downloads have been run for this track. */
  download: TrackDownload | null;
  /** BPM, beat grid and key of the downloaded file. Null until it has been analyzed. */
  analysis: TrackAnalysis | null;
}

/** As returned by the analyzer helper (analyzer/audio_analyzer/analyze.py). Confidences are 0–1. */
export interface AnalysisResult {
  analyzerVersion: number;
  durationSec: number;
  /** Constant tempo across the track, to 2 decimals. */
  bpm: number;
  bpmConfidence: number;
  /** Constant grid: beat n is at firstBeatSec + n * 60 / bpm; bars start at firstDownbeatSec. */
  grid: { firstBeatSec: number; firstDownbeatSec: number; beatsPerBar: number; downbeatConfidence: number };
  /** ID3 TKEY spelling, e.g. "F#m". */
  key: string;
  /** e.g. "11A". */
  camelot: string;
  keyConfidence: number;
  /** The grid or key is uncertain; the user should check by ear. */
  lowConfidence: boolean;
}

export interface TrackAnalysis {
  status: 'done' | 'failed';
  result: AnalysisResult | null;
  /** TBPM and TKEY were saved in the file (MP3 only). */
  tagsWritten: boolean;
  message: string | null;
}

/** done: audio saved. needs-review: a video was found but scored too low to download without the user. */
export type DownloadStatus = 'done' | 'needs-review' | 'not-found' | 'failed';

export interface TrackDownload {
  status: DownloadStatus;
  /** Best YouTube video, with title and artist as read from the video title. Null when none was found. */
  source: { title: string; artist: string; durationMs: number | null; score: number; reasons: ScoreReason[]; url: string } | null;
  filePath: string | null;
  message: string | null;
}

/** pending: not searched yet. failed: the source could not be reached. confirmed: chosen by the user. */
export type MatchStatus = 'pending' | 'high' | 'review' | 'needs-choice' | 'low' | 'unavailable' | 'confirmed' | 'failed';

export type ReasonKind = 'match' | 'partial' | 'miss' | 'penalty' | 'bonus';

export interface ScoreReason {
  kind: ReasonKind;
  label: string;
  points: number;
}

export interface Candidate {
  id: number;
  provider: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  releaseYear: number | null;
  versionLabel: string | null;
  sourceUrl: string;
  score: number;
  reasons: ScoreReason[];
  selected: boolean;
}

export interface MatchProgress {
  projectId: number;
  state: 'running' | 'finished' | 'cancelled' | 'stopped';
  done: number;
  total: number;
  /** Track being searched now, for the per-track indicator. */
  currentTrackId: number | null;
  /** Track that just finished, so the renderer can update one row. */
  track: Track | null;
  message: string | null;
}

/** Same shape as matching progress; track is the row that just finished downloading. */
export type DownloadProgress = MatchProgress;
/** Same shape as matching progress; track is the row that was just analyzed. */
export type AnalysisProgress = MatchProgress;

/** Installed versions, or null when the tool could not be run. */
export interface ToolCheck {
  ytdlp: string | null;
  ffmpeg: string | null;
}

export type SourceType = 'spotify-account-export' | 'csv' | 'json';

export type ImportPreview =
  | {
      status: 'ready';
      sourceType: SourceType;
      playlists: { name: string; trackCount: number; skipped: number }[];
    }
  /** Unrecognized CSV: the user maps columns, then commits with that mapping. */
  | { status: 'needs-mapping'; headers: string[]; sampleRows: string[][] };

export type { ColumnMapping, DownloadStart, FolderPurpose, ImportCommit, ImportFile, MatchStart, SelectCandidate };

/** The only surface the renderer can reach. Exposed by the preload as `window.api`. */
export interface Api {
  projects: {
    list(): Promise<Project[]>;
    get(id: number): Promise<Project | null>;
    create(name: string): Promise<Project>;
    delete(id: number): Promise<void>;
  };
  tracks: {
    list(projectId: number): Promise<Track[]>;
  };
  imports: {
    preview(file: ImportFile): Promise<ImportPreview>;
    commit(request: ImportCommit): Promise<Track[]>;
  };
  matching: {
    /** Starts a background run and resolves with how many tracks it will search. */
    start(request: MatchStart): Promise<number>;
    cancel(projectId: number): Promise<void>;
    /** Latest progress of a run still going for this project, or null. */
    current(projectId: number): Promise<MatchProgress | null>;
    candidates(trackId: number): Promise<Candidate[]>;
    select(request: SelectCandidate): Promise<Track>;
    markUnavailable(trackId: number): Promise<Track>;
    /** Drops the user's choice and restores the automatic result. */
    reset(trackId: number): Promise<Track>;
    /** Returns an unsubscribe function. */
    onProgress(listener: (progress: MatchProgress) => void): () => void;
  };
  downloads: {
    /** Starts a background run and resolves with how many tracks it will process. Requires YouTube downloads on. */
    start(request: DownloadStart): Promise<number>;
    cancel(projectId: number): Promise<void>;
    current(projectId: number): Promise<DownloadProgress | null>;
    /** Shows the track's downloaded file in File Explorer. */
    reveal(trackId: number): Promise<void>;
    checkTools(): Promise<ToolCheck>;
    onProgress(listener: (progress: DownloadProgress) => void): () => void;
  };
  analysis: {
    /** Analyzes downloaded tracks that are new, changed or failed. Resolves with how many it will analyze. */
    start(projectId: number): Promise<number>;
    cancel(projectId: number): Promise<void>;
    current(projectId: number): Promise<AnalysisProgress | null>;
    onProgress(listener: (progress: AnalysisProgress) => void): () => void;
  };
  settings: {
    get(): Promise<Settings>;
    update(patch: SettingsPatch): Promise<Settings>;
  };
  dialog: {
    chooseFolder(purpose: FolderPurpose): Promise<string | null>;
  };
}
