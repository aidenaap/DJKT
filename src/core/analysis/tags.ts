import { extname } from 'node:path';
import NodeID3 from 'node-id3';
import type { AnalysisResult } from '../../shared/types/api';

/**
 * Saves TBPM and TKEY in an MP3, keeping its other tags. TBPM is a whole number, as the ID3 spec requires;
 * the exact BPM stays in the app. Returns false for other formats, which keep their results in the app only.
 */
export async function writeTags(filePath: string, result: AnalysisResult): Promise<boolean> {
  if (extname(filePath).toLowerCase() !== '.mp3') return false;
  await NodeID3.Promise.update({ bpm: String(Math.round(result.bpm)), initialKey: result.key }, filePath);
  return true;
}
