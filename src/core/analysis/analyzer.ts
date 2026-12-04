import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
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
/** Includes warming every worker; the first start compiles librosa's numba code. */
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
    console.info(`[analyzer] starting: ${bin} ${args.join(' ')} (pid ${proc.pid ?? 'none'})`);
    let stderr = '';
    proc.stderr.setEncoding('utf8').on('data', (d: string) => {
      stderr = (stderr + d).slice(-2000);
      for (const line of d.split(/\r?\n/)) if (line.trim()) console.error(`[analyzer] ${line}`);
    });
    return new Promise<AnalyzerInfo>((resolve, reject) => {
      const timer = setTimeout(() => {
        proc.kill();
        reject(new ToolError(`The audio analyzer did not start within ${START_TIMEOUT_MS / 1000} s. ${setupHint}`));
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
          console.info(`[analyzer] ready: version ${message.version}, ${message.workers} workers`);
          return resolve({ version: message.version ?? 0, workers: Math.max(1, message.workers ?? 1) });
        }
        const waiting = message.id === undefined ? undefined : pending.get(message.id);
        if (!waiting || message.id === undefined) return;
        pending.delete(message.id);
        clearTimeout(waiting.timer);
        console.info(`[analyzer] #${message.id} ${message.ok ? 'done' : `failed: ${message.error}`}`);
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
    async analyze(filePath: string, ffmpeg: string): Promise<AnalysisResult> {
      await ready();
      const proc = child!;
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          console.error(`[analyzer] #${id} timed out after ${TRACK_TIMEOUT_MS / 1000} s; restarting the helper`);
          reject(new ToolError(`Analysis took longer than ${TRACK_TIMEOUT_MS / 60_000} minutes, so the analyzer was restarted.`));
          proc.kill();
        }, TRACK_TIMEOUT_MS);
        pending.set(id, { resolve, reject, timer });
        console.info(`[analyzer] #${id} sent ${filePath}`);
        proc.stdin.write(`${JSON.stringify({ id, path: filePath, ffmpeg })}\n`);
      });
    },

    /** Closing stdin lets the helper exit by itself; it is killed if it does not. */
    stop(): void {
      const proc = child;
      if (!proc) return;
      proc.stdin.end();
      setTimeout(() => proc.kill(), 2000).unref();
    },
  };
}
