import type {
  AnalysisEdit,
  ColumnMapping,
  CuesSave,
  DownloadStart,
  ExportStart,
  ExportTarget,
  FolderPurpose,
  ImportCommit,
  ImportFile,
  MatchStart,
  SelectCandidate,
  SetEdit,
  SetExport,
  SetSettings,
  Settings,
  SettingsPatch,
} from '../validation/schemas';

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
  /** Cues the user set in the cue editor. They replace the detected cues everywhere and survive re-analysis. Null until saved. */
  userCues: CuePoint[] | null;
  /** Where the user set bar 1 in the cue editor, in seconds. Null: the analyzer's first downbeat. */
  userDownbeatSec: number | null;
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
  /** 1-10: loudness, kick, onset density and spectral change, lowered by quiet stretches. Missing before analyzer version 3. */
  energy?: number;
  /** 1-10: steady beat grid, kick on the beat and repeating bars. Missing before analyzer version 3. */
  danceability?: number;
  /** The grid or key is uncertain; the user should check by ear. */
  lowConfidence: boolean;
  /** The user set or confirmed the BPM and key in track details. Kept when the track is analyzed again. */
  edited?: boolean;
  /** Phrases, sections and cue points. Missing in results from analyzer version 1. */
  cues?: CueAnalysis;
}

export type SectionLabel = 'intro' | 'main' | 'build' | 'drop' | 'breakdown' | 'outro';

/** A cue on a downbeat. Hot cues use slots 0-7 (A-H); memory cues have no slot. */
export interface CuePoint {
  name: string;
  kind: 'hot' | 'memory';
  slot: number | null;
  startSec: number;
  section: SectionLabel;
  /** Also export a memory cue at this spot. Always true for memory cues; on by default for hot cues. */
  memory: boolean;
}

/** Detected by the analyzer. User edits will be stored apart from this, so re-analysis never replaces them. */
export interface CueAnalysis {
  confidence: number;
  /** Phrases were unclear or no drop was found; the user should check the cues. */
  lowConfidence: boolean;
  sections: { label: SectionLabel; startSec: number; bars: number }[];
  points: CuePoint[];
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

/** Files written by an export. zipPath is null when no zip was asked for. */
/** A track the set creator can use: downloaded and analyzed, with BPM, key, energy and danceability. */
export interface SetTrack {
  id: number;
  title: string;
  artist: string;
  bpm: number;
  key: string;
  /** 1-10. */
  energy: number;
  /** 1-10. */
  danceability: number;
  durationSec: number;
}

/** Why one track follows another: an overall rating and plain-language notes on tempo, key, energy and groove. */
export interface SetTransition {
  /** 0-1. */
  score: number;
  quality: 'smooth' | 'good' | 'bold' | 'rough';
  notes: string[];
}

export type SetRole = 'Opener' | 'Build' | 'Peak' | 'Cooldown' | 'Groove' | 'Closer';

export interface SetItem {
  track: SetTrack;
  locked: boolean;
  role: SetRole;
  /** From the previous track; null for the first. */
  transition: SetTransition | null;
}

export interface SetView {
  settings: SetSettings;
  items: SetItem[];
  /** Tracks the user took out; Regenerate leaves them out until restored. */
  removed: SetTrack[];
  /** Downloaded and analyzed tracks with every value the set creator needs. */
  usable: SetTrack[];
  /** Tracks without audio or a complete analysis; they are not used. */
  incomplete: number;
  durationSec: number;
  /** One sentence on the result: length, what was left out and why. Null before the first set. */
  summary: string | null;
}

export interface ExportResult {
  target: ExportTarget;
  /** rekordbox.xml or Traktor .nml; null for Serato, whose cues are written into the MP3s. */
  libraryPath: string | null;
  m3uPath: string;
  zipPath: string | null;
  tracks: number;
  /** Tracks exported with BPM, key and beat grid. */
  analyzed: number;
  /** Serato: MP3s whose cues and grid were written into their tags. */
  tagged: number;
  /** Fragmented (DASH) .m4a files rewritten as plain MP4 so DJ apps can import them. */
  repaired: number;
}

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

export type { AnalysisEdit, ColumnMapping, CuesSave, DownloadStart, ExportStart, ExportTarget, FolderPurpose, ImportCommit, ImportFile, MatchStart, SelectCandidate };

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
    /** Saves the user's BPM and key (or confirms them), rewrites MP3 tags and clears Check. */
    edit(request: AnalysisEdit): Promise<Track>;
    onProgress(listener: (progress: AnalysisProgress) => void): () => void;
  };
  cues: {
    /** Saves the user's cues for a track; export uses them in place of the detected ones. */
    save(request: CuesSave): Promise<Track>;
    /** Deletes the user's cues, so the detected cues apply again. */
    reset(trackId: number): Promise<Track>;
    /** The track's downloaded audio, for the editor's waveform and preview. */
    audio(trackId: number): Promise<{ data: Uint8Array<ArrayBuffer>; type: string }>;
  };
  exports: {
    /** Writes rekordbox.xml and an .m3u8 for the project's downloaded tracks, plus a zip when asked. */
    start(request: ExportStart): Promise<ExportResult>;
    /** Shows the project's latest export in File Explorer. */
    reveal(projectId: number): Promise<void>;
  };
  sets: {
    /** The saved set, re-scored against the current analysis. */
    get(projectId: number): Promise<SetView>;
    /** Builds the best set around the user's locked and removed tracks, saves it and returns it. */
    generate(edit: SetEdit): Promise<SetView>;
    /** Saves a moved, locked or removed track without rebuilding, and re-scores the transitions. */
    save(edit: SetEdit): Promise<SetView>;
    /** Writes the set, in order, as its own playlist for the chosen DJ app plus an .m3u8. */
    export(request: SetExport): Promise<ExportResult>;
    /** Shows the latest set export in File Explorer. */
    reveal(projectId: number): Promise<void>;
  };
  settings: {
    get(): Promise<Settings>;
    update(patch: SettingsPatch): Promise<Settings>;
  };
  dialog: {
    chooseFolder(purpose: FolderPurpose): Promise<string | null>;
  };
}
