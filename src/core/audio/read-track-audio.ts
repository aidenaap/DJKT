import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const TYPES: Record<string, string> = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg' };
const log = (message: string) => console.log(`[audio] ${message}`);

/**
 * Bytes and MIME type of a track's downloaded file, for the cue editor's waveform and preview. Sent over IPC so the
 * renderer plays it from a blob: URL, with no custom protocol or file:// access. Only files the app downloaded are read.
 */
export async function readTrackAudio(trackId: number, filePath: string | null): Promise<{ data: Uint8Array<ArrayBuffer>; type: string }> {
  if (!filePath) {
    log(`track ${trackId}: no downloaded file in the app's records`);
    throw new Error('This track has no downloaded file in the app’s records. Download it first.');
  }
  try {
    const data = await readFile(filePath);
    const type = TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    log(`track ${trackId} → ${filePath} (${(data.byteLength / 1e6).toFixed(1)} MB, ${type})`);
    return { data: new Uint8Array(data), type };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    log(`track ${trackId}: cannot read ${filePath}: ${reason}`);
    throw new Error(`Cannot read ${filePath}: ${reason}`);
  }
}
