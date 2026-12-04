import type { AnalysisResult, CuePoint } from '../../shared/types/api';

/** Within this many seconds a memory cue counts as a copy of a hot cue. */
const SAME_SPOT_SEC = 0.05;

/**
 * Hot cues carry a memory flag (on unless the user turned it off) instead of a separate memory cue at the same spot.
 * Older results and saved cues listed both; the copies are folded into the hot cue's flag.
 */
export function normalizeCues(points: CuePoint[]): CuePoint[] {
  const hot = points.filter((p) => p.kind === 'hot');
  return points
    .filter((p) => p.kind === 'hot' || !hot.some((h) => Math.abs(h.startSec - p.startSec) < SAME_SPOT_SEC))
    .map((p) => ({ ...p, memory: p.kind === 'memory' ? true : (p.memory ?? true) }));
}

/** The analysis with bar 1 moved to where the user set it in the cue editor, for the export's beat grid. */
export function withDownbeat(result: AnalysisResult | null, downbeatSec: number | null): AnalysisResult | null {
  return result && downbeatSec !== null ? { ...result, grid: { ...result.grid, firstDownbeatSec: downbeatSec } } : result;
}
