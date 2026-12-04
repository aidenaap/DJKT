import type { DownloadProgress, Track } from '../../shared/types/api';
import { AUDIO_FORMAT_LABELS, RIGHTS_NOTICE } from '../../shared/constants/download-status';
import type { AudioFormat } from '../../shared/validation/schemas';
import { el, errorMessage } from './dom';
import { icon } from './icons';
import type { RunLock } from './run-lock';

interface Options {
  projectId: number;
  tracks: () => Track[];
  onTrack: (track: Track) => void;
  /** Track being downloaded now, or null when idle. */
  onCurrent: (trackId: number | null) => void;
  /** Format chosen in Settings, shown on the card. */
  audioFormat: AudioFormat;
  /** Shared by the project's steps: one run at a time. */
  lock: RunLock;
}

const needsDownload = (t: Track) => t.download === null || t.download.status === 'failed';

/** Card state from saved download records only; "Completed" needs every eligible track handled. */
function downloadState(all: Track[]): [status: string, label: string] {
  const failed = all.filter((t) => t.download?.status === 'failed').length;
  const check = all.filter((t) => t.download?.status === 'needs-review').length;
  if (!all.some((t) => t.download)) return ['pending', 'Not started'];
  if (failed) return ['failed', `${failed.toLocaleString()} failed`];
  if (all.some(needsDownload)) return ['pending', 'Incomplete'];
  if (check) return ['needs-review', `${check.toLocaleString()} to check`];
  return ['done', 'Completed'];
}

/** Card shown in place of the download panel while YouTube downloads are off. */
export function downloadsOffCard(): HTMLElement {
  return el(
    'section',
    { 'aria-labelledby': 'download-heading', class: 'panel' },
    el(
      'div',
      { class: 'panel-head' },
      el('span', { class: 'step', 'aria-hidden': 'true' }, '03'),
      el('h2', { id: 'download-heading' }, 'Audio downloads'),
    ),
    el('div', { class: 'panel-body' }, el('p', { class: 'panel-text' }, 'To download audio for matched tracks from YouTube, turn on YouTube downloads in Settings.')),
    el(
      'div',
      { class: 'panel-controls' },
      el(
        'div',
        { class: 'panel-meter' },
        el('div', { class: 'panel-meter-row' }, el('p', { class: 'text-sm' }, 'YouTube downloads are off'), el('span', { class: 'status-badge', 'data-status': 'pending' }, 'Off')),
        el('progress', { class: 'match-progress', max: '1', value: '0', 'aria-label': 'Tracks downloaded' }),
      ),
      el('div', { class: 'panel-actions' }, el('a', { href: '#/settings', class: 'btn btn-secondary' }, 'Open Settings')),
    ),
  );
}

/** Processing step 03: start, cancel and progress for a YouTube download run. Only created when YouTube downloads are on. */
export function createDownloadPanel({ projectId, tracks, onTrack, onCurrent, audioFormat, lock }: Options) {
  const start = el('button', { type: 'button', class: 'btn btn-primary' });
  const cancel = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' }, 'Cancel');
  const chip = el('span', { class: 'status-badge' });
  const bar = el('progress', { class: 'match-progress', max: '1', value: '0' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-sm font-semibold' });
  const count = el('p', { class: 'text-sm tabular-nums' });
  const element = el(
    'section',
    { 'aria-labelledby': 'download-heading', class: 'panel' },
    el('div', { class: 'panel-head' }, el('span', { class: 'step', 'aria-hidden': 'true' }, '03'), el('h2', { id: 'download-heading' }, 'Audio downloads')),
    el(
      'div',
      { class: 'panel-body' },
      el('p', { class: 'panel-text' }, 'Saves audio from each track’s best YouTube match to this project’s folder. Low scores wait for you to check them.'),
      el(
        'div',
        { class: 'flex items-center gap-1 text-sm' },
        el('span', {}, 'Audio quality: ', el('strong', {}, AUDIO_FORMAT_LABELS[audioFormat])),
        el('a', { href: '#/settings', class: 'btn-icon', 'aria-label': 'Change audio quality in Settings', title: 'Audio settings' }, icon('gear', 18)),
      ),
      el('p', { class: 'notice' }, RIGHTS_NOTICE),
    ),
    el('div', { class: 'panel-controls' }, el('div', { class: 'panel-meter' }, el('div', { class: 'panel-meter-row' }, count, chip), bar), status, el('div', { class: 'panel-actions' }, start, cancel)),
  );

  let running = false;

  function idle(): void {
    running = false;
    lock.set('Downloads', false);
    const all = tracks();
    const pending = all.filter(needsDownload).length;
    const done = all.filter((t) => t.download?.status === 'done').length;
    start.textContent = `Download ${pending.toLocaleString()} track${pending === 1 ? '' : 's'}`;
    start.disabled = pending === 0 || lock.blocks('Downloads');
    start.hidden = false;
    cancel.hidden = true;
    [chip.dataset['status'], chip.textContent] = downloadState(all);
    bar.dataset['state'] = 'idle';
    bar.setAttribute('aria-label', 'Tracks downloaded');
    bar.max = Math.max(all.length, 1);
    bar.value = done;
    count.removeAttribute('aria-hidden');
    count.textContent = `${done.toLocaleString()} of ${all.length.toLocaleString()} tracks downloaded`;
    onCurrent(null);
  }

  function show(p: DownloadProgress): void {
    if (p.track) onTrack(p.track);
    if (p.state === 'running') {
      running = true;
      lock.set('Downloads', true);
      start.hidden = true;
      cancel.hidden = false;
      cancel.disabled = false;
      chip.dataset['status'] = 'searching';
      chip.textContent = 'Downloading';
      bar.dataset['state'] = 'running';
      bar.setAttribute('aria-label', 'Download progress');
      bar.max = p.total;
      bar.value = p.done;
      const now = tracks().find((t) => t.id === p.currentTrackId);
      count.setAttribute('aria-hidden', 'true');
      count.textContent = `Downloading… ${p.done} of ${p.total} tracks${now ? ` · ${now.title}` : ''}`;
      onCurrent(p.currentTrackId);
      if (p.done % 10 === 0) status.textContent = p.done === 0 ? 'Downloads started.' : `${p.done} of ${p.total} tracks processed.`;
      return;
    }
    idle();
    const all = tracks();
    const done = all.filter((t) => t.download?.status === 'done').length;
    const check = all.filter((t) => t.download?.status === 'needs-review').length;
    const lead = { finished: 'Downloads finished.', cancelled: `Downloads cancelled after ${p.done} of ${p.total} tracks.`, stopped: p.message ?? 'Downloads stopped.' }[p.state];
    status.textContent = `${lead} ${done.toLocaleString()} downloaded${check ? `, ${check.toLocaleString()} to check` : ''}.`;
  }

  start.addEventListener('click', async () => {
    start.disabled = true; // no double start while the request is in flight
    lock.set('Downloads', true);
    try {
      const total = await window.api.downloads.start({ projectId });
      if (total > 0) show({ projectId, state: 'running', done: 0, total, currentTrackId: null, track: null, message: null });
      else idle();
    } catch (e) {
      status.textContent = errorMessage(e);
      idle();
    }
  });
  cancel.addEventListener('click', () => {
    cancel.disabled = true;
    status.textContent = 'Cancelling…';
    void window.api.downloads.cancel(projectId);
  });

  const unsubscribe = window.api.downloads.onProgress((p) => {
    if (!element.isConnected) return unsubscribe();
    if (p.projectId === projectId) show(p);
  });

  idle();
  void window.api.downloads.current(projectId).then((p) => p && show(p));

  return {
    element,
    refresh(): void {
      if (!running) idle();
    },
  };
}
