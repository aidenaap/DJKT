import type { MatchProgress, Track } from '../../shared/types/api';
import { MATCH_STATUS_LABELS, MATCH_STATUS_ORDER } from '../../shared/constants/match-status';
import { el, errorMessage } from './dom';

interface Options {
  projectId: number;
  tracks: () => Track[];
  /** A track finished; the screen replaces that row. */
  onTrack: (track: Track) => void;
  /** Track being searched now, or null when idle. */
  onCurrent: (trackId: number | null) => void;
}

const needsSearch = (t: Track) => !t.matchManual && (t.matchStatus === 'pending' || t.matchStatus === 'failed');

export function summarize(tracks: Track[]): string {
  const counts = MATCH_STATUS_ORDER.map((s) => [s, tracks.filter((t) => t.matchStatus === s).length] as const).filter(([, n]) => n > 0);
  return counts.map(([s, n]) => `${n.toLocaleString()} ${MATCH_STATUS_LABELS[s].toLowerCase()}`).join(', ');
}

/** Start, cancel and progress for a matching run. Survives leaving and reopening the project. */
export function createMatchPanel({ projectId, tracks, onTrack, onCurrent }: Options) {
  const start = el('button', { type: 'button', class: 'btn btn-primary' });
  const cancel = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' }, 'Cancel');
  const bar = el('progress', { class: 'match-progress', max: '1', value: '0', 'aria-label': 'Matching progress', hidden: '' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'font-semibold' });
  // Visible count updates on every track; the live region above is announced less often.
  const count = el('p', { class: 'font-semibold tabular-nums', 'aria-hidden': 'true', hidden: '' });
  const element = el(
    'section',
    { 'aria-labelledby': 'match-heading', class: 'flex flex-col gap-4' },
    el('h2', { id: 'match-heading' }, 'Find matching recordings'),
    el(
      'p',
      { class: 'max-w-[68ch] text-ink-soft' },
      'Searches MusicBrainz, an open music database, with each track’s title, artist, album and ISRC. Nothing else leaves your PC, and no audio is downloaded. Expect about one track per second. Tracks you decided yourself are kept when you re-run.',
    ),
    el('div', { class: 'flex flex-wrap items-center gap-4' }, start, cancel),
    bar,
    count,
    status,
  );

  let running = false;

  function idle(): void {
    running = false;
    const pending = tracks().filter(needsSearch).length;
    start.textContent = pending > 0 ? `Match ${pending.toLocaleString()} track${pending === 1 ? '' : 's'}` : 'Re-run matching';
    start.dataset['scope'] = pending > 0 ? 'unmatched' : 'all';
    start.hidden = false;
    cancel.hidden = true;
    bar.hidden = true;
    count.hidden = true;
    onCurrent(null);
  }

  function show(p: MatchProgress): void {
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
      count.textContent = `Matching… ${p.done} of ${p.total} tracks.`;
      onCurrent(p.currentTrackId);
      // Announce every 10 tracks, not every update, so screen readers are not flooded.
      if (p.done % 10 === 0) status.textContent = p.done === 0 ? 'Matching started.' : `${p.done} of ${p.total} tracks matched.`;
      return;
    }
    idle();
    const summary = summarize(tracks());
    const lead = { finished: 'Matching finished.', cancelled: `Matching cancelled after ${p.done} of ${p.total} tracks.`, stopped: p.message ?? 'Matching stopped.' }[p.state];
    status.textContent = `${lead} ${summary}.`;
  }

  start.addEventListener('click', async () => {
    const scope = start.dataset['scope'] === 'all' ? 'all' : 'unmatched';
    try {
      const total = await window.api.matching.start({ projectId, scope });
      if (total === 0) status.textContent = 'Every track already has your decision. Use a track’s details to undo one.';
      else show({ projectId, state: 'running', done: 0, total, currentTrackId: null, track: null, message: null });
    } catch (e) {
      status.textContent = errorMessage(e);
    }
  });
  cancel.addEventListener('click', () => {
    cancel.disabled = true;
    status.textContent = 'Cancelling after the current search…';
    void window.api.matching.cancel(projectId);
  });

  const unsubscribe = window.api.matching.onProgress((p) => {
    if (!element.isConnected) return unsubscribe(); // screen was left
    if (p.projectId === projectId) show(p);
  });

  idle();
  void window.api.matching.current(projectId).then((p) => p && show(p));

  return {
    element,
    /** Refresh the button label after a manual decision or a new import. */
    refresh(): void {
      if (!running) idle();
    },
  };
}
