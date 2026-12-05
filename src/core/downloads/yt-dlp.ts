import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ToolCheck } from '../../shared/types/api';
import { ensurePlainM4a } from '../audio/m4a-container';
import type { AudioFormat } from '../../shared/validation/schemas';

/** yt-dlp and ffmpeg from a chosen folder, or from the system PATH when no folder is set. */
export interface ToolPaths {
  ytdlp: string;
  ffmpeg: string;
  /** Passed to yt-dlp as --ffmpeg-location; null lets yt-dlp find ffmpeg on PATH. */
  ffmpegFolder: string | null;
}

export function toolPaths(folder: string | null): ToolPaths {
  const exe = process.platform === 'win32' ? '.exe' : '';
  return folder
    ? { ytdlp: join(folder, `yt-dlp${exe}`), ffmpeg: join(folder, `ffmpeg${exe}`), ffmpegFolder: folder }
    : { ytdlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffmpegFolder: null };
}

/** A tool failure. The message is shown to the user. */
export class ToolError extends Error {}

/** A tool that prints nothing for this long is treated as hung and stopped. */
const STALL_MS = 120_000;

/** Runs a tool without a shell and resolves with stdout. Rejects with yt-dlp's last ERROR line, on abort, or on a stall. */
export function runTool(bin: string, args: string[], signal: AbortSignal): Promise<string> {
  const name = basename(bin);
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const child = spawn(bin, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let timer: NodeJS.Timeout | undefined;
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        child.kill();
        reject(new ToolError(`${name} stopped responding.`));
      }, STALL_MS);
    };
    const onAbort = () => child.kill();
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    bump();
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      stdout += d;
      bump();
    });
    child.stderr.setEncoding('utf8').on('data', (d: string) => {
      stderr += d;
      bump();
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      cleanup();
      reject(new ToolError(error.code === 'ENOENT' ? `${name} was not found. Set up the download tools in Settings.` : `${name} could not start. ${error.message}`));
    });
    child.on('close', (code) => {
      cleanup();
      if (signal.aborted) return reject(signal.reason);
      if (code === 0) return resolve(stdout);
      const line = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR')).pop();
      reject(new ToolError(line ? line.replace(/^ERROR:\s*/, '') : `${name} exited with code ${code}.`));
    });
  });
}

/** Windows-safe file or folder name: no reserved characters or device names (CON, CON.txt), no trailing dot or space. */
export function safeFileName(text: string): string {
  const cleaned = text
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150)
    .replace(/[. ]+$/, '');
  return !cleaned || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(cleaned) ? 'Untitled' : cleaned;
}

/**
 * mp3-320: constant 320 kbps MP3, the highest MP3 setting and the most compatible with DJ software.
 * m4a: YouTube's AAC stream copied as-is, with no re-encode. Falls back to the best stream converted to M4A.
 */
const AUDIO_ARGS: Record<AudioFormat, { ext: string; args: string[] }> = {
  'mp3-320': { ext: 'mp3', args: ['-f', 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '320K'] },
  m4a: { ext: 'm4a', args: ['-f', 'bestaudio[ext=m4a]/bestaudio/best', '-x', '--audio-format', 'm4a'] },
};

/**
 * Saves a YouTube video's audio as <folder>/<fileStem>.<ext> and returns that path. An existing file is reused,
 * so a re-run links it instead of downloading again.
 */
export async function downloadAudio(
  paths: ToolPaths,
  format: AudioFormat,
  videoId: string,
  folder: string,
  fileStem: string,
  signal: AbortSignal,
): Promise<string> {
  const { ext, args } = AUDIO_ARGS[format];
  const target = join(folder, `${fileStem}.${ext}`);
  if (existsSync(target)) return target;
  mkdirSync(folder, { recursive: true });
  await runTool(
    paths.ytdlp,
    [
      '--encoding', 'utf-8',
      '--no-playlist',
      '--no-warnings',
      '--no-progress',
      ...args,
      ...(paths.ffmpegFolder ? ['--ffmpeg-location', paths.ffmpegFolder] : []),
      // "%" starts a field in yt-dlp output templates, so literal ones are doubled.
      '-o', `${join(folder, fileStem).replace(/%/g, '%%')}.%(ext)s`,
      `https://www.youtube.com/watch?v=${videoId}`,
    ],
    signal,
  );
  if (!existsSync(target)) throw new ToolError(`yt-dlp finished but no ${ext.toUpperCase()} was saved. Check that ffmpeg is set up in Settings.`);
  // yt-dlp keeps YouTube's fragmented (DASH) M4A as is; rekordbox cannot import that, so it becomes a plain MP4.
  await ensurePlainM4a(target, paths.ffmpeg);
  return target;
}

export async function checkTools(paths: ToolPaths): Promise<ToolCheck> {
  const version = async (bin: string, flag: string) => {
    try {
      return await runTool(bin, [flag], AbortSignal.timeout(15_000));
    } catch {
      return null;
    }
  };
  const [ytdlp, ffmpeg] = await Promise.all([version(paths.ytdlp, '--version'), version(paths.ffmpeg, '-version')]);
  return { ytdlp: ytdlp?.trim() || null, ffmpeg: ffmpeg ? (/version (\S+)/.exec(ffmpeg)?.[1] ?? 'installed') : null };
}
