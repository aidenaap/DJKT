import type { AnalysisResult, CuePoint } from '../../shared/types/api';

/** One downloaded track as written to the export files, in playlist order. */
export interface ExportTrack {
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  filePath: string;
  /** Null when the track has not been analyzed; it is exported without BPM, key or grid. */
  analysis: AnalysisResult | null;
  /** The user's cues if they edited them, otherwise the detected ones. */
  cues: CuePoint[];
}
