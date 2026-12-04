import { spawn, spawnSync, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { AnalysisResult } from '../../shared/types/api';
import { ToolError } from '../downloads/yt-dlp';

/** How to start the helper: the bundled exe, or Python running analyzer/main.py in development. */
export interface AnalyzerCommand {
  bin: string;
  args: string[];
  /** Shown when `bin` cannot be started: how to install or point the app at it. */
  setupHint: string;
}

export interface AnalyzerInfo {
  version: number;
  /** Tracks it analyzes at once. */
  workers: number;
}

/** A track this slow means the helper is stuck; it is restarted. */
const TRACK_TIMEOUT_MS = 300_000;
// Covers compiling librosa (twice if the cache was damaged) and waiting for workers before falling back to one process.
const START_TIMEOUT_MS = 180_000;

/** One stdout line: the start-up notice, or a reply to request `id`. */
interface Message {
  /** false: the helper cannot run (missing Python packages); `error` says why. */
  ready?: boolean;
  version?: number;
  workers?: number;
  id?: number;
  ok?: boolean;
  result?: AnalysisResult;
  error?: string;
}

/**
 * Ends the helper and its worker processes. Windows does not end children with their parent, so taskkill /T ends the
 * whole tree. Synchronous, so it completes while the app is quitting.
 */
function killTree(proc: ChildProcess): void {
  if (proc.exitCode !== null || proc.signalCode !== null || proc.pid === undefined) return;
  if (process.platform === 'win32') {
    const r = spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    if (r.status === 0) return;
  }
  proc.kill();
}

/**
 * The long-lived Python analyzer (librosa). Started on first use and kept running, so its start-up cost is paid once;
 * it analyzes `workers` tracks in parallel. Restarted on the next request if it exits.
 */
export function createAnalyzer(command: () => AnalyzerCommand) {
  let child: ChildProcessWithoutNullStreams | null = null;
  let info: Promise<AnalyzerInfo> | null = null;
  let nextId = 1;
  const pending = new Map<number, { resolve: (r: AnalysisResult) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();

  function failAll(error: Error): void {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    pending.clear();
  }

  function start(): Promise<AnalyzerInfo> {
    const { bin, args, setupHint } = command();
    // UTF-8 pipes: Windows Python otherwise reads stdin in the ANSI code page and mangles non-ASCII file paths.
    const proc = spawn(bin, args, { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' } });
    child = proc;
    let stderr = '';
    proc.stderr.setEncoding('utf8').on('data', (d: string) => {
      stderr = (stderr + d).slice(-2000);
      for (const line of d.split(/\r?\n/)) if (line.trim()) console.error(`[analyzer] ${line}`);
    });
    return new Promise<AnalyzerInfo>((resolve, reject) => {
      const timer = setTimeout(() => {
        killTree(proc);
        reject(new ToolError('The audio analyzer took too long to start.'));
      }, START_TIMEOUT_MS);
      createInterface({ input: proc.stdout }).on('line', (line) => {
        let message: Message;
        try {
          message = JSON.parse(line);
        } catch {
          return; // not a reply
        }
        if (message.ready === false) {
          clearTimeout(timer);
          return reject(new ToolError(`${message.error ?? 'The audio analyzer cannot run.'} ${setupHint}`));
        }
        if (message.ready) {
          clearTimeout(timer);
          return resolve({ version: message.version ?? 0, workers: Math.max(1, message.workers ?? 1) });
        }
        const waiting = message.id === undefined ? undefined : pending.get(message.id);
        if (!waiting || message.id === undefined) return;
        pending.delete(message.id);
        clearTimeout(waiting.timer);
        if (message.ok && message.result) waiting.resolve(message.result);
        else waiting.reject(new ToolError(message.error ?? 'Analysis failed.'));
      });
      proc.on('error', (error: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        console.error(`[analyzer] could not start ${bin}: ${error.message}`);
        reject(new ToolError(error.code === 'ENOENT' ? `The audio analyzer was not found (${bin}). ${setupHint}` : `The audio analyzer could not start. ${error.message}`));
      });
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (child === proc) {
          child = null;
          info = null;
        }
        const detail = stderr.trim().split(/\r?\n/).pop() ?? '';
        console.error(`[analyzer] exited with code ${code}`);
        const error = new ToolError(`The audio analyzer stopped (code ${code}). ${detail} ${code ? setupHint : ''}`.trim());
        reject(error);
        failAll(error);
      });
    });
  }

  function ready(): Promise<AnalyzerInfo> {
    info ??= start().catch((error: unknown) => {
      info = null;
      throw error;
    });
    return info;
  }

  return {
    ready,

    /** ffmpeg: used only for formats libsndfile cannot read, such as M4A. */
    /** bpmRange: [min, max) BPM; tempos outside it come back halved or doubled. */
    async analyze(filePath: string, ffmpeg: string, bpmRange: [number, number]): Promise<AnalysisResult> {
      await ready();
      const proc = child!;
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new ToolError('Analysis took too long, so the analyzer was restarted.'));
          killTree(proc);
        }, TRACK_TIMEOUT_MS);
        pending.set(id, { resolve, reject, timer });
        proc.stdin.write(`${JSON.stringify({ id, path: filePath, ffmpeg, bpmRange })}\n`);
      });
    },

    /** Called on quit: closes stdin, then ends the helper and its workers at once (a timer would not outlive the app). */
    stop(): void {
      const proc = child;
      if (!proc) return;
      child = null;
      info = null;
      proc.stdin.end();
      killTree(proc);
    },
  };
}
