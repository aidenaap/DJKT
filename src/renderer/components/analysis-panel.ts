import type { AnalysisProgress, Track } from '../../shared/types/api';
import { el, errorMessage } from './dom';
import type { RunLock } from './run-lock';

interface Options {
  projectId: number;
  tracks: () => Track[];
  onTrack: (track: Track) => void;
  /** Shared by the project's steps: one run at a time. */
  lock: RunLock;
}

const downloaded = (t: Track) => t.download?.status === 'done';
/** Estimate for the button; the main process also re-analyzes files that changed on disk. */
const needsAnalysis = (t: Track) => downloaded(t) && (t.analysis === null || t.analysis.status === 'failed');

function analysisState(all: Track[]): [status: string, label: string] {
  const failed = all.filter((t) => t.analysis?.status === 'failed').length;
  const check = all.filter((t) => t.analysis?.result?.lowConfidence).length;
  if (!all.some((t) => t.analysis)) return ['pending', 'Not started'];
  if (failed) return ['failed', `${failed.toLocaleString()} failed`];
  if (all.some(needsAnalysis)) return ['pending', 'Incomplete'];
  if (check) return ['needs-review', `${check.toLocaleString()} to check`];
  return ['done', 'Completed'];
}

/** Processing step 04: BPM, beat grid and key for downloaded tracks. */
export function createAnalysisPanel({ projectId, tracks, onTrack, lock }: Options) {
  const start = el('button', { type: 'button', class: 'btn btn-primary' });
  const cancel = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' }, 'Cancel');
  const chip = el('span', { class: 'status-badge' });
  const bar = el('progress', { class: 'match-progress', max: '1', value: '0' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-sm font-semibold' });
  const count = el('p', { class: 'text-sm tabular-nums' });
  const element = el(
    'section',
    { 'aria-labelledby': 'analysis-heading', class: 'panel' },
    el('div', { class: 'panel-head' }, el('span', { class: 'step', 'aria-hidden': 'true' }, '04'), el('h2', { id: 'analysis-heading' }, 'BPM, key and hot cues')),
    el(
      'div',
      { class: 'panel-body' },
      el(
        'p',
        { class: 'panel-text' },
        'Measures each downloaded track’s tempo, beat grid, key, energy and danceability on your PC, then saves the BPM and key in the MP3’s tags so DJ software can read them. Unchanged files are not analyzed again. Tracks marked “Check” are uncertain; confirm them by ear.',
      ),
    ),
    el('div', { class: 'panel-controls' }, el('div', { class: 'panel-meter' }, el('div', { class: 'panel-meter-row' }, count, chip), bar), status, el('div', { class: 'panel-actions' }, start, cancel)),
  );

  let running = false;

  function idle(): void {
    running = false;
    lock.set('Analysis', false);
    const all = tracks();
    const ready = all.filter(downloaded).length;
    const done = all.filter((t) => t.analysis?.status === 'done').length;
    const pending = all.filter(needsAnalysis).length;
    start.textContent = pending ? `Analyze ${pending.toLocaleString()} track${pending === 1 ? '' : 's'}` : 'Check for changes';
    start.disabled = ready === 0 || lock.blocks('Analysis');
    start.hidden = false;
    cancel.hidden = true;
    cancel.disabled = false;
    [chip.dataset['status'], chip.textContent] = analysisState(all);
    bar.dataset['state'] = 'idle';
    bar.setAttribute('aria-label', 'Tracks analyzed');
    bar.max = Math.max(ready, 1);
    bar.value = done;
    count.removeAttribute('aria-hidden');
    count.textContent = ready ? `${done.toLocaleString()} of ${ready.toLocaleString()} downloaded tracks analyzed` : 'Download tracks first; only saved audio can be analyzed.';
  }

  function show(p: AnalysisProgress): void {
    if (p.track) onTrack(p.track);
    if (p.state === 'running') {
      running = true;
      lock.set('Analysis', true);
      start.hidden = true;
      cancel.hidden = false;
      chip.dataset['status'] = 'searching';
      chip.textContent = 'Analyzing';
      bar.dataset['state'] = 'running';
      bar.setAttribute('aria-label', 'Analysis progress');
      bar.max = p.total;
      bar.value = p.done;
      count.setAttribute('aria-hidden', 'true');
      count.textContent = `Analyzing… ${p.done} of ${p.total} tracks`;
      if (p.done % 10 === 0) status.textContent = p.done === 0 ? 'Analysis started.' : `${p.done} of ${p.total} tracks analyzed.`;
      return;
    }
    idle();
    const all = tracks();
    const check = all.filter((t) => t.analysis?.result?.lowConfidence).length;
    const failed = all.filter((t) => t.analysis?.status === 'failed');
    const lead = { finished: 'Analysis finished.', cancelled: `Analysis cancelled after ${p.done} of ${p.total} tracks.`, stopped: p.message ?? 'Analysis stopped.' }[p.state];
    // A stopped run already names the failure; otherwise say how many failed and why the first one did.
    const failures = failed.length && p.state !== 'stopped' ? ` ${failed.length.toLocaleString()} failed: ${failed[0]!.analysis!.message ?? 'Unknown error.'}` : '';
    status.textContent = `${lead}${failures}${check ? ` ${check.toLocaleString()} to check by ear.` : ''}`;
  }

  start.addEventListener('click', async () => {
    start.disabled = true;
    lock.set('Analysis', true);
    status.textContent = 'Starting the analyzer…';
    try {
      const total = await window.api.analysis.start(projectId);
      if (total > 0) show({ projectId, state: 'running', done: 0, total, currentTrackId: null, track: null, message: null });
      else {
        idle();
        status.textContent = 'Every downloaded track is already analyzed.';
      }
    } catch (e) {
      status.textContent = errorMessage(e);
      idle();
    }
  });
  cancel.addEventListener('click', () => {
    cancel.disabled = true;
    status.textContent = 'Cancelling… tracks already being analyzed will finish.';
    void window.api.analysis.cancel(projectId);
  });

  const unsubscribe = window.api.analysis.onProgress((p) => {
    if (!element.isConnected) return unsubscribe();
    if (p.projectId === projectId) show(p);
  });

  idle();
  void window.api.analysis.current(projectId).then((p) => p && show(p));

  return {
    element,
    refresh(): void {
      if (!running) idle();
    },
  };
}
