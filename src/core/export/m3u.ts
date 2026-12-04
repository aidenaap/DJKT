import { relative } from 'node:path';
import type { ExportTrack } from './types';

/** Extended M3U (UTF-8) for Mixxx, VirtualDJ and others. Paths are relative to the playlist's folder. */
export function buildM3u(tracks: ExportTrack[], playlistFolder: string): string {
  const lines = ['#EXTM3U'];
  for (const t of tracks) {
    const seconds = t.durationMs === null ? -1 : Math.round(t.durationMs / 1000);
    lines.push(`#EXTINF:${seconds},${t.artist} - ${t.title}`.replace(/[\r\n]+/g, ' '), relative(playlistFolder, t.filePath));
  }
  return lines.join('\r\n') + '\r\n';
}
