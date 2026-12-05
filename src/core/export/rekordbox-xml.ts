import type { SectionLabel } from '../../shared/types/api';
import type { ExportTrack } from './types';
import { xmlAttrs } from './xml';

/** Hot cue colors by section, so a deck shows the track's shape at a glance. */
const SECTION_RGB: Record<SectionLabel, [number, number, number]> = {
  intro: [40, 226, 20],
  main: [255, 140, 0],
  build: [230, 200, 0],
  drop: [230, 40, 40],
  breakdown: [48, 90, 255],
  outro: [180, 50, 255],
};


/** rekordbox Location: file://localhost/C:/Music/My%20Song.mp3, each path segment percent-encoded. */
export function fileUri(filePath: string): string {
  const segments = filePath.replace(/\\/g, '/').split('/');
  const encoded = segments.map((s, i) => (i === 0 && /^[A-Za-z]:$/.test(s) ? s : encodeURIComponent(s)));
  const path = encoded.join('/');
  return `file://localhost${path.startsWith('/') ? '' : '/'}${path}`;
}

const attrs = xmlAttrs;

const KINDS: Record<string, string> = { mp3: 'MP3 File', m4a: 'M4A File', aac: 'M4A File', wav: 'WAV File', aif: 'AIFF File', aiff: 'AIFF File', flac: 'FLAC File' };
/** The Kind rekordbox writes in its own XML, from the file extension. */
export const fileKind = (filePath: string) => KINDS[/\.([^.\\/]+)$/.exec(filePath)?.[1]?.toLowerCase() ?? ''] ?? '';

/**
 * The beat grid and cue points of one track. Cues are POSITION_MARK elements: Type 0 (cue), Num 0-7 for hot cues
 * A-H with a section color, -1 for memory cues. The caller passes the user's cues when they edited them.
 */
function trackChildren(t: ExportTrack): string[] {
  const a = t.analysis;
  if (!a) return [];
  // The grid keeps the precise BPM so beats stay aligned across the whole track; only the shown BPM is rounded.
  const tempo = `<TEMPO ${attrs({ Inizio: a.grid.firstDownbeatSec.toFixed(3), Bpm: a.bpm.toFixed(2), Metro: `${a.grid.beatsPerBar}/4`, Battito: 1 })}/>`;
  // A hot cue with its memory flag on also gets a memory cue (Num -1) at the same spot.
  const marks = t.cues.flatMap((p) => {
    const base = { Name: p.name, Type: 0, Start: p.startSec.toFixed(3) };
    const memory = `<POSITION_MARK ${attrs({ ...base, Num: -1 })}/>`;
    if (p.kind !== 'hot' || p.slot === null) return [memory];
    const [Red, Green, Blue] = SECTION_RGB[p.section];
    const hot = `<POSITION_MARK ${attrs({ ...base, Num: p.slot, Red, Green, Blue })}/>`;
    return p.memory === false ? [hot] : [memory, hot];
  });
  return [tempo, ...marks];
}

/** rekordbox XML with every track in the collection and one playlist in playlist order. */
export function buildRekordboxXml(playlistName: string, tracks: ExportTrack[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<DJ_PLAYLISTS Version="1.0.0">',
    `  <PRODUCT ${attrs({ Name: 'Synthetic DJ', Version: '1.0', Company: '' })}/>`,
    `  <COLLECTION Entries="${tracks.length}">`,
  ];
  tracks.forEach((t, i) => {
    const track = attrs({
      TrackID: i + 1,
      Name: t.title,
      Artist: t.artist,
      Album: t.album ?? '',
      TotalTime: t.durationMs === null ? 0 : Math.round(t.durationMs / 1000),
      AverageBpm: t.analysis ? Math.round(t.analysis.bpm).toFixed(2) : '0.00',
      Tonality: t.analysis?.key ?? '',
      Kind: fileKind(t.filePath),
      Location: fileUri(t.filePath),
    });
    const children = trackChildren(t);
    if (children.length === 0) lines.push(`    <TRACK ${track}/>`);
    else lines.push(`    <TRACK ${track}>`, ...children.map((c) => `      ${c}`), '    </TRACK>');
  });
  lines.push(
    '  </COLLECTION>',
    '  <PLAYLISTS>',
    '    <NODE Type="0" Name="ROOT" Count="1">',
    `      <NODE ${attrs({ Name: playlistName, Type: 1, KeyType: 0, Entries: tracks.length })}>`,
    ...tracks.map((_, i) => `        <TRACK Key="${i + 1}"/>`),
    '      </NODE>',
    '    </NODE>',
    '  </PLAYLISTS>',
    '</DJ_PLAYLISTS>',
    '',
  );
  return lines.join('\n');
}
