import { randomUUID } from 'node:crypto';
import type { KeyName } from '../../shared/constants/keys';
import type { ExportTrack } from './types';
import { xmlAttrs } from './xml';

/**
 * Traktor collection (.nml) with one playlist. Traktor's Import Playlist reads it with each track's BPM, key, beat
 * grid and cues. Cue types: 0 cue, 4 grid marker; HOTCUE 0-7 is the hot cue slot, -1 a stored cue only.
 */

/** Traktor's MUSICAL_KEY: 0-11 major keys from C, 12-23 minor keys from Cm. */
const KEY_VALUE: Record<KeyName, number> = {
  C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11,
  Cm: 12, 'C#m': 13, Dm: 14, Ebm: 15, Em: 16, Fm: 17, 'F#m': 18, Gm: 19, 'G#m': 20, Am: 21, Bbm: 22, Bm: 23,
};

/** Volume a path on a Mac target is assumed to be on; Traktor matches tracks by volume, folder and file name. */
const MAC_VOLUME = 'Macintosh HD';

/**
 * Traktor's LOCATION: VOLUME is the drive ("C:") or the Mac disk name, DIR the folders each written as "/:name",
 * and the playlist key is VOLUME + DIR + FILE.
 */
export function traktorLocation(filePath: string): { VOLUME: string; DIR: string; FILE: string; key: string } {
  const parts = filePath.replace(/\\/g, '/').split('/');
  const FILE = parts.pop() ?? '';
  const drive = /^[A-Za-z]:$/.test(parts[0] ?? '') ? parts.shift()! : null;
  const folders = parts.filter(Boolean);
  const DIR = `${folders.map((f) => `/:${f}`).join('')}/:`;
  const VOLUME = drive ?? MAC_VOLUME;
  return { VOLUME, DIR, FILE, key: `${VOLUME}${DIR}${FILE}` };
}

const ms = (sec: number) => (sec * 1000).toFixed(6);

function entry(t: ExportTrack): string[] {
  const { key: _key, ...location } = traktorLocation(t.filePath);
  const a = t.analysis;
  const lines = [
    `<ENTRY ${xmlAttrs({ TITLE: t.title, ARTIST: t.artist })}>`,
    `  <LOCATION ${xmlAttrs({ ...location, VOLUMEID: location.VOLUME })}></LOCATION>`,
    `  <ALBUM ${xmlAttrs({ TITLE: t.album ?? '' })}></ALBUM>`,
    `  <INFO ${xmlAttrs({ PLAYTIME: t.durationMs === null ? 0 : Math.round(t.durationMs / 1000), ...(a ? { KEY: a.key } : {}) })}></INFO>`,
  ];
  if (a) {
    lines.push(
      `  <TEMPO ${xmlAttrs({ BPM: a.bpm.toFixed(6), BPM_QUALITY: '100.000000' })}></TEMPO>`,
      `  <MUSICAL_KEY ${xmlAttrs({ VALUE: KEY_VALUE[a.key as KeyName] ?? 0 })}></MUSICAL_KEY>`,
      // The grid marker sits on the first downbeat and takes no hot cue slot.
      `  <CUE_V2 ${xmlAttrs({ NAME: 'AutoGrid', DISPL_ORDER: 0, TYPE: 4, START: ms(a.grid.firstDownbeatSec), LEN: '0.000000', REPEATS: -1, HOTCUE: -1 })}></CUE_V2>`,
    );
  }
  for (const c of t.cues) {
    const hotcue = c.kind === 'hot' && c.slot !== null ? c.slot : -1;
    lines.push(`  <CUE_V2 ${xmlAttrs({ NAME: c.name || 'n.n.', DISPL_ORDER: 0, TYPE: 0, START: ms(c.startSec), LEN: '0.000000', REPEATS: -1, HOTCUE: hotcue })}></CUE_V2>`);
  }
  lines.push('</ENTRY>');
  return lines;
}

export function buildTraktorNml(playlistName: string, tracks: ExportTrack[]): string {
  const indent = (n: number, lines: string[]) => lines.map((l) => `${' '.repeat(n)}${l}`);
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
    '<NML VERSION="19">',
    '  <HEAD COMPANY="www.native-instruments.com" PROGRAM="Traktor"></HEAD>',
    '  <MUSICFOLDERS></MUSICFOLDERS>',
    `  <COLLECTION ENTRIES="${tracks.length}">`,
    ...indent(4, tracks.flatMap(entry)),
    '  </COLLECTION>',
    '  <PLAYLISTS>',
    '    <NODE TYPE="FOLDER" NAME="$ROOT">',
    '      <SUBNODES COUNT="1">',
    `        <NODE ${xmlAttrs({ TYPE: 'PLAYLIST', NAME: playlistName })}>`,
    `          <PLAYLIST ${xmlAttrs({ ENTRIES: tracks.length, TYPE: 'LIST', UUID: randomUUID().replace(/-/g, '') })}>`,
    ...tracks.map((t) => `            <ENTRY><PRIMARYKEY ${xmlAttrs({ TYPE: 'TRACK', KEY: traktorLocation(t.filePath).key })}></PRIMARYKEY></ENTRY>`),
    '          </PLAYLIST>',
    '        </NODE>',
    '      </SUBNODES>',
    '    </NODE>',
    '  </PLAYLISTS>',
    '</NML>',
    '',
  ].join('\n');
}
