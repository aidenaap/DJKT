import { spawn } from 'node:child_process';
import { open, rename, rm } from 'node:fs/promises';

/** Box types that mark a fragmented (DASH) MP4. YouTube serves M4A audio this way; rekordbox rejects it as invalid. */
const FRAGMENT_BOXES = new Set(['moof', 'sidx', 'mfra']);

/**
 * True when an .m4a is a fragmented (DASH) MP4 rather than a plain one: a top-level moof/sidx box, or a "dash"
 * brand. Reads only box headers.
 */
export async function isFragmentedMp4(path: string): Promise<boolean> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const header = Buffer.alloc(16);
    let offset = 0;
    while (offset + 8 <= size) {
      const { bytesRead } = await file.read(header, 0, 16, offset);
      if (bytesRead < 8) break;
      let boxSize = header.readUInt32BE(0);
      const type = header.toString('latin1', 4, 8);
      if (boxSize === 1 && bytesRead >= 16) boxSize = Number(header.readBigUInt64BE(8));
      else if (boxSize === 0) boxSize = size - offset; // runs to the end of the file
      if (type === 'ftyp' && header.toString('latin1', 8, 12) === 'dash') return true;
      if (FRAGMENT_BOXES.has(type)) return true;
      if (boxSize < 8) break; // not an MP4 box layout; leave the file alone
      offset += boxSize;
    }
    return false;
  } finally {
    await file.close();
  }
}

/** Rewrites a fragmented .m4a as a plain MP4 in place: same audio stream and tags, no re-encode. */
export async function remuxM4a(path: string, ffmpeg: string): Promise<void> {
  const temp = `${path}.remux.m4a`;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpeg, ['-nostdin', '-v', 'error', '-y', '-i', path, '-map', '0:a', '-c', 'copy', '-map_metadata', '0', '-movflags', '+faststart', '-f', 'mp4', temp], { windowsHide: true });
    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr = (stderr + d).slice(-1000)));
    child.on('error', (e) => reject(new Error(`ffmpeg could not start (${e.message}). Set up the download tools in Settings.`)));
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg could not rewrite the file. ${stderr.trim().split(/\r?\n/).pop() ?? ''}`.trim()))));
  }).catch(async (e: unknown) => {
    await rm(temp, { force: true });
    throw e;
  });
  await rename(temp, path);
}

/** Makes an .m4a readable by rekordbox if it is fragmented. True when the file was rewritten. */
export async function ensurePlainM4a(path: string, ffmpeg: string): Promise<boolean> {
  if (!path.toLowerCase().endsWith('.m4a') || !(await isFragmentedMp4(path))) return false;
  await remuxM4a(path, ffmpeg);
  return true;
}
