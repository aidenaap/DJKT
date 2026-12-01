import type { ToolPaths } from '../../downloads/yt-dlp';
import { runTool } from '../../downloads/yt-dlp';
import type { ProviderCandidate } from '../../matching/types';
import type { SearchProvider } from './types';

/**
 * YouTube search through yt-dlp's "ytsearch" (no API key). Returns video metadata only; downloading is done
 * separately by the download runner, and only when the user turns YouTube downloads on.
 */
const RESULTS_PER_SEARCH = 8;
export const VIDEO_ID = /^[\w-]{11}$/;

export interface VideoEntry {
  id: string;
  title: string;
  channel: string | null;
  durationMs: number | null;
}

/** Bracketed parts made only of these words describe the upload, not the recording, so they are dropped. */
const NOISE = new Set(['official', 'audio', 'lyrics', 'lyric', 'visualizer', 'visualiser', 'hd', 'hq', '4k', 'explicit']);
const isNoise = (inner: string) => {
  const words = inner.toLowerCase().replace(/^official lyric video$|^lyric video$/, 'lyrics').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.length > 0 && words.every((w) => NOISE.has(w));
};

/**
 * Reads "Artist - Title (Official Audio)" style video titles. Auto-generated "Artist - Topic" channels use the
 * plain track title, so their channel name is the artist. "(Official Video)" is kept, so scoring sees a music video.
 */
export function parseVideoTitle(videoTitle: string, channel: string | null): { title: string; artist: string } {
  const title = videoTitle.replace(/\s*[([]([^()[\]]*)[)\]]/g, (segment, inner: string) => (isNoise(inner) ? '' : segment)).trim();
  const topic = channel?.endsWith(' - Topic') ?? false;
  const channelArtist = (channel ?? '').replace(/ - Topic$/, '').replace(/\s*VEVO$/i, '').replace(/\s+official$/i, '').trim();
  const dash = topic ? null : /^(.+?)\s+[-–—]\s+(.+)$/.exec(title);
  return dash ? { artist: dash[1]!.trim(), title: dash[2]!.trim() } : { artist: channelArtist, title };
}

export function toCandidate(video: VideoEntry): ProviderCandidate {
  const { title, artist } = parseVideoTitle(video.title, video.channel);
  return {
    provider: 'youtube',
    providerItemId: video.id,
    title,
    artist,
    artists: [],
    album: null,
    durationMs: video.durationMs,
    releaseYear: null,
    isrcs: [],
    versionHints: null,
    sourceUrl: `https://www.youtube.com/watch?v=${video.id}`,
  };
}

/** Entries from `yt-dlp --flat-playlist --dump-single-json ytsearchN:…`. Anything that is not a plain video is skipped. */
export function readSearchOutput(json: string): VideoEntry[] {
  const body = JSON.parse(json) as { entries?: Record<string, unknown>[] };
  return (body.entries ?? []).flatMap((e) => {
    if (typeof e['id'] !== 'string' || !VIDEO_ID.test(e['id']) || typeof e['title'] !== 'string') return [];
    const channel = typeof e['channel'] === 'string' ? e['channel'] : typeof e['uploader'] === 'string' ? e['uploader'] : null;
    const duration = typeof e['duration'] === 'number' ? Math.round(e['duration'] * 1000) : null;
    return [{ id: e['id'], title: e['title'], channel, durationMs: duration }];
  });
}

export function createYouTubeProvider(paths: () => ToolPaths): SearchProvider {
  return {
    id: 'youtube',
    label: 'YouTube',
    async search(request, signal) {
      if (request.kind === 'isrc') return []; // YouTube cannot be searched by ISRC
      const query = request.exact ? `${request.artist} - ${request.title}` : `${request.artist} ${request.title} audio`;
      const out = await runTool(
        paths().ytdlp,
        ['--encoding', 'utf-8', '--flat-playlist', '--dump-single-json', '--no-warnings', `ytsearch${RESULTS_PER_SEARCH}:${query}`],
        signal,
      );
      return readSearchOutput(out).map(toCandidate);
    },
  };
}
