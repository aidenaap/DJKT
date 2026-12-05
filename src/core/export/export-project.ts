import { createWriteStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';
import type { ExportResult, ExportTarget } from '../../shared/types/api';
import { buildM3u } from './m3u';
import { buildRekordboxXml } from './rekordbox-xml';
import { writeSeratoTags } from './serato-tags';
import { buildTraktorNml } from './traktor-nml';
import type { ExportTrack } from './types';

interface Request {
  name: string;
  /** The project's folder: the files are written next to its audio. */
  folder: string;
  /** Base for the export file names, already safe for the file system. */
  fileStem: string;
  tracks: ExportTrack[];
  /** The DJ app the cues are written for. */
  target: ExportTarget;
  zip: boolean;
  /** Where the zip will be unzipped on another computer. When set, the zip's rekordbox or Traktor file points there. */
  targetFolder?: string | null;
  /** Rewrites a fragmented (DASH) .m4a as a plain MP4 so DJ apps can import it; true when the file changed. */
  repairM4a?: (filePath: string) => Promise<boolean>;
}

/** A file in `folder` on the other computer, using that system's separator (a drive letter means Windows). */
export function targetPath(folder: string, name: string): string {
  const sep = /^[A-Za-z]:/.test(folder) ? '\\' : '/';
  return `${folder.replace(/[\\/]+$/, '')}${sep}${name}`;
}

/** The library file for a target: rekordbox.xml or a Traktor .nml. Serato needs none; its cues are in the MP3s. */
const LIBRARY: Record<ExportTarget, { suffix: string; build: (name: string, tracks: ExportTrack[]) => string } | null> = {
  rekordbox: { suffix: ' - rekordbox.xml', build: buildRekordboxXml },
  traktor: { suffix: ' - Traktor.nml', build: buildTraktorNml },
  serato: null,
};

/**
 * Writes the target's cues and an .m3u8 (for any app) to the project folder: a rekordbox.xml, a Traktor .nml, or
 * Serato tags inside each MP3. The optional zip is portable: the audio at its root, an .m3u8 with plain file names,
 * and, given the target folder, the library file with locations in that folder.
 */
export async function exportProject({ name, folder, fileStem, tracks, target, zip, targetFolder = null, repairM4a }: Request): Promise<ExportResult> {
  if (tracks.length === 0) throw new Error('No downloaded tracks to export yet.');
  // YouTube's M4A audio is fragmented MP4, which rekordbox reports as an invalid file format. Fixed before export.
  let repaired = 0;
  if (repairM4a) for (const t of tracks) if (await repairM4a(t.filePath)) repaired++;
  await mkdir(folder, { recursive: true });
  const library = LIBRARY[target];
  const libraryPath = library ? join(folder, `${fileStem}${library.suffix}`) : null;
  const m3uPath = join(folder, `${fileStem}.m3u8`);
  if (library && libraryPath) await writeFile(libraryPath, library.build(name, tracks), 'utf8');
  await writeFile(m3uPath, buildM3u(tracks, folder), 'utf8');

  // Serato: one file at a time, before zipping, so the zip carries the tagged audio.
  let tagged = 0;
  if (target === 'serato') for (const t of tracks) if (await writeSeratoTags(t)) tagged++;

  let zipPath: string | null = null;
  if (zip) {
    zipPath = join(folder, `${fileStem}.zip`);
    const archive = new ZipFile();
    // Audio is already compressed, so it is stored as is. The M3U inside lists the files by name.
    for (const t of tracks) archive.addFile(t.filePath, basename(t.filePath), { compress: false });
    archive.addBuffer(Buffer.from(buildM3u(tracks.map((t) => ({ ...t, filePath: join(folder, basename(t.filePath)) })), folder)), basename(m3uPath));
    if (library && libraryPath && targetFolder) {
      const moved = tracks.map((t) => ({ ...t, filePath: targetPath(targetFolder, basename(t.filePath)) }));
      archive.addBuffer(Buffer.from(library.build(name, moved), 'utf8'), basename(libraryPath), { compress: false });
    }
    archive.end();
    await pipeline(archive.outputStream, createWriteStream(zipPath));
  }

  return { target, libraryPath, m3uPath, zipPath, tracks: tracks.length, analyzed: tracks.filter((t) => t.analysis).length, tagged, repaired };
}
