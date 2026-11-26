import { cleanText } from '../normalizers/fields';
import type { ImportedTrack, ParsedPlaylist } from '../types';

/**
 * Spotify "Download your data" export (Playlist1.json, Playlist2.json, …):
 * { playlists: [{ name, items: [{ track: { trackName, artistName, albumName, trackUri } | null, episode, localTrack }] }] }
 * The export has no durations or ISRCs.
 */
interface SpotifyItem {
  track?: { trackName?: unknown; artistName?: unknown; albumName?: unknown; trackUri?: unknown } | null;
}
interface SpotifyExport {
  playlists: { name?: unknown; items?: SpotifyItem[] }[];
}

export function isSpotifyAccountExport(json: unknown): json is SpotifyExport {
  const playlists = (json as SpotifyExport | null)?.playlists;
  return (
    Array.isArray(playlists) &&
    playlists.some((p) => Array.isArray(p?.items) && p.items.some((item) => typeof item?.track?.trackName === 'string'))
  );
}

export function importSpotifyAccountExport(json: SpotifyExport): ParsedPlaylist[] {
  return json.playlists.map((playlist, index) => {
    const items = Array.isArray(playlist.items) ? playlist.items : [];
    const tracks: ImportedTrack[] = [];
    for (const item of items) {
      const title = cleanText(item?.track?.trackName);
      // Episodes, audiobooks and local files have no `track` object.
      if (!item?.track || title === null) continue;
      const uri = cleanText(item.track.trackUri);
      tracks.push({
        title,
        artist: cleanText(item.track.artistName) ?? '',
        album: cleanText(item.track.albumName),
        durationMs: null,
        isrc: null,
        sourceMetadata: uri ? { spotifyUri: uri } : {},
      });
    }
    return { name: cleanText(playlist.name) ?? `Playlist ${index + 1}`, tracks, skipped: items.length - tracks.length };
  });
}
