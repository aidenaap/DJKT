import type { DownloadProgress, Track } from '../../shared/types/api';
import { RIGHTS_NOTICE } from '../../shared/constants/download-status';
import { el, errorMessage } from './dom';

interface Options {
  projectId: number;
  tracks: () => Track[];
  onTrack: (track: Track) => void;
  /** Track being downloaded now, or null when idle. */
  onCurrent: (trackId: number | null) => void;
}

const needsDownload = (t: Track) => t.download === null || t.download.status === 'failed';

/** Start, cancel and progress for a YouTube download run. Only created when YouTube downloads are on. */
export function createDownloadPanel({ projectId, tracks, onTrack, onCurrent }: Options) {
  const start = el('button', { type: 'button', class: 'btn btn-primary' });
  const cancel = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' }, 'Cancel');
  const bar = el('progress', { class: 'match-progress', max: '1', value: '0', 'aria-label': 'Download progress', hidden: '' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'font-semibold' });
  const count = el('p', { class: 'font-semibold tabular-nums', 'aria-hidden': 'true', hidden: '' });
  const element = el(
    'section',
    { 'aria-labelledby': 'download-heading', class: 'flex flex-col gap-4' },
    el('h2', { id: 'download-heading' }, 'Download audio from YouTube'),
    el(
      'p',
      { class: 'max-w-[68ch] text-ink-soft' },
      'Finds the best YouTube video for each track with the same scoring as matching, then saves its audio as an MP3 in your library folder. Tracks below the review score are not downloaded; open a track to check its video and download it yourself.',
    ),
    el('p', { class: 'max-w-[68ch] font-semibold' }, RIGHTS_NOTICE),
    el('div', { class: 'flex flex-wrap items-center gap-4' }, start, cancel),
    bar,
    count,
    status,
  );

  let running = false;

  function idle(): void {
    running = false;
    const pending = tracks().filter(needsDownload).length;
    start.textContent = `Download ${pending.toLocaleString()} track${pending === 1 ? '' : 's'}`;
    start.disabled = pending === 0;
    start.hidden = false;
    cancel.hidden = true;
    bar.hidden = true;
    count.hidden = true;
    onCurrent(null);
  }

  function show(p: DownloadProgress): void {
    if (p.track) onTrack(p.track);
    if (p.state === 'running') {
      running = true;
      start.hidden = true;
      cancel.hidden = false;
      cancel.disabled = false;
      bar.hidden = false;
      bar.max = p.total;
      bar.value = p.done;
      count.hidden = false;
      count.textContent = `Downloading… ${p.done} of ${p.total} tracks.`;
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
    try {
      const total = await window.api.downloads.start({ projectId });
      if (total > 0) show({ projectId, state: 'running', done: 0, total, currentTrackId: null, track: null, message: null });
    } catch (e) {
      status.textContent = errorMessage(e);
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
