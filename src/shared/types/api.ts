import type { ColumnMapping, ImportCommit, ImportFile, MatchStart, SelectCandidate, Settings, SettingsPatch } from '../validation/schemas';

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

export type SourceType = 'spotify-account-export' | 'csv' | 'json';

export type ImportPreview =
  | {
      status: 'ready';
      sourceType: SourceType;
      playlists: { name: string; trackCount: number; skipped: number }[];
    }
  /** Unrecognized CSV: the user maps columns, then commits with that mapping. */
  | { status: 'needs-mapping'; headers: string[]; sampleRows: string[][] };

export type { ColumnMapping, ImportCommit, ImportFile, MatchStart, SelectCandidate };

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
  settings: {
    get(): Promise<Settings>;
    update(patch: SettingsPatch): Promise<Settings>;
  };
  dialog: {
    chooseFolder(): Promise<string | null>;
  };
}
