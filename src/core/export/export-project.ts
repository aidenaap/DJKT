import { createWriteStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';
import type { ExportResult } from '../../shared/types/api';
import { buildM3u } from './m3u';
import { buildRekordboxXml } from './rekordbox-xml';
import type { ExportTrack } from './types';

interface Request {
  name: string;
  /** The project's folder: the files are written next to its audio. */
  folder: string;
  /** Base for the export file names, already safe for the file system. */
  fileStem: string;
  tracks: ExportTrack[];
  zip: boolean;
}

/** Writes rekordbox.xml and an .m3u8 to the project folder, and optionally a zip of them with the audio. */
export async function exportProject({ name, folder, fileStem, tracks, zip }: Request): Promise<ExportResult> {
  if (tracks.length === 0) throw new Error('No downloaded tracks to export yet.');
  await mkdir(folder, { recursive: true });
  const xmlPath = join(folder, `${fileStem} - rekordbox.xml`);
  const m3uPath = join(folder, `${fileStem}.m3u8`);
  await writeFile(xmlPath, buildRekordboxXml(name, tracks), 'utf8');
  await writeFile(m3uPath, buildM3u(tracks, folder), 'utf8');

  let zipPath: string | null = null;
  if (zip) {
    zipPath = join(folder, `${fileStem}.zip`);
    const archive = new ZipFile();
    // Audio is already compressed, so it is stored as is. The M3U inside lists the files by name.
    for (const t of tracks) archive.addFile(t.filePath, basename(t.filePath), { compress: false });
    archive.addBuffer(Buffer.from(buildM3u(tracks.map((t) => ({ ...t, filePath: join(folder, basename(t.filePath)) })), folder)), basename(m3uPath));
    archive.end();
    await pipeline(archive.outputStream, createWriteStream(zipPath));
  }

  return { xmlPath, m3uPath, zipPath, tracks: tracks.length, analyzed: tracks.filter((t) => t.analysis).length };
}
