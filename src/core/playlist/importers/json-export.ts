import { cleanText, parseDuration, parseIsrc } from '../normalizers/fields';
import type { ImportedTrack, ParsedPlaylist } from '../types';

/**
 * Generic JSON playlist exports. Accepts an array of tracks, an object with a track array
 * (`tracks`, `items`, `songs`, or Spotify Web API style `tracks.items`), or `{ playlists: [...] }` of those.
 * Each entry may be flat ({ title, artist, ... }) or wrap the track ({ track: { name, artists: [{ name }] } }).
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function importJsonExport(json: unknown, fallbackName: string): ParsedPlaylist[] {
  const containers = isObj(json) && Array.isArray(json['playlists']) ? json['playlists'] : [json];
  return containers.flatMap((container, index) => {
    const items = trackArray(container);
    if (!items) return [];
    const tracks = items.map(toTrack).filter((t): t is ImportedTrack => t !== null);
    const name = isObj(container) ? (cleanText(container['name']) ?? cleanText(container['title'])) : null;
    return [{ name: name ?? (containers.length > 1 ? `${fallbackName} ${index + 1}` : fallbackName), tracks, skipped: items.length - tracks.length }];
  });
}

function trackArray(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (!isObj(value)) return null;
  for (const k of ['tracks', 'items', 'songs']) {
    const v = value[k];
    if (Array.isArray(v)) return v;
    if (isObj(v) && Array.isArray(v['items'])) return v['items'];
  }
  return null;
}

/** First non-empty text among the keys. Arrays of names are joined; objects use their `name`. */
function pick(record: Obj, keys: string[]): string | null {
  for (const k of keys) {
    const v = record[k];
    const text = Array.isArray(v) ? cleanText(v.map(nameOf).filter(Boolean).join(', ')) : nameOf(v);
    if (text) return text;
  }
  return null;
}
const nameOf = (v: unknown): string | null => (isObj(v) ? cleanText(v['name']) : cleanText(v));

function toTrack(item: unknown): ImportedTrack | null {
  if (!isObj(item)) return null;
  const record = isObj(item['track']) ? item['track'] : item;
  const title = pick(record, ['title', 'trackName', 'name', 'track', 'song', 'songName']);
  if (title === null) return null;
  const externalIds = isObj(record['external_ids']) ? record['external_ids'] : {};
  const msValue = record['duration_ms'] ?? record['durationMs'];
  return {
    title,
    artist: pick(record, ['artist', 'artists', 'artistName', 'artistNames']) ?? '',
    album: pick(record, ['album', 'albumName']),
    durationMs: msValue !== undefined ? parseDuration(msValue, true) : parseDuration(record['duration'] ?? record['length']),
    isrc: parseIsrc(record['isrc'] ?? externalIds['isrc']),
    sourceMetadata: {},
  };
}
