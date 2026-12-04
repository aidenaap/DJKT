import type { MatchProgress, Track } from '../../shared/types/api';
import { MATCH_STATUS_LABELS, MATCH_STATUS_ORDER } from '../../shared/constants/match-status';
import { el, errorMessage } from './dom';
import type { RunLock } from './run-lock';

interface Options {
  projectId: number;
  tracks: () => Track[];
  /** A track finished; the screen replaces that row. */
  onTrack: (track: Track) => void;
  /** Track being searched now, or null when idle. */
  onCurrent: (trackId: number | null) => void;
  /** Shared by the project's steps: one run at a time. */
  lock: RunLock;
}

const needsSearch = (t: Track) => !t.matchManual && (t.matchStatus === 'pending' || t.matchStatus === 'failed');
const TO_REVIEW = new Set<Track['matchStatus']>(['review', 'needs-choice', 'low']);

export function summarize(tracks: Track[]): string {
  const counts = MATCH_STATUS_ORDER.map((s) => [s, tracks.filter((t) => t.matchStatus === s).length] as const).filter(([, n]) => n > 0);
  return counts.map(([s, n]) => `${n.toLocaleString()} ${MATCH_STATUS_LABELS[s].toLowerCase()}`).join(', ');
}

/** Card state from the tracks themselves, so "Completed" only shows once every track was searched. */
function matchState(all: Track[]): [status: string, label: string] {
  const failed = all.filter((t) => t.matchStatus === 'failed').length;
  const pending = all.filter((t) => t.matchStatus === 'pending').length;
  const review = all.filter((t) => TO_REVIEW.has(t.matchStatus)).length;
  if (pending === all.length) return ['pending', 'Not started'];
  if (failed) return ['failed', `${failed.toLocaleString()} failed`];
  if (pending) return ['pending', 'Incomplete'];
  if (review) return ['review', `${review.toLocaleString()} to review`];
  return ['done', 'Completed'];
}

/** Processing step 02: start, cancel and progress for a matching run. Survives leaving and reopening the project. */
export function createMatchPanel({ projectId, tracks, onTrack, onCurrent, lock }: Options) {
  const start = el('button', { type: 'button', class: 'btn btn-primary' });
  const cancel = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' }, 'Cancel');
  const chip = el('span', { class: 'status-badge' });
  const bar = el('progress', { class: 'match-progress', max: '1', value: '0' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-sm font-semibold' });
  // While running the count updates on every track, so it is hidden from screen readers; the live region is announced less often.
  const count = el('p', { class: 'text-sm tabular-nums' });
  const element = el(
    'section',
    { 'aria-labelledby': 'match-heading', class: 'panel' },
    el('div', { class: 'panel-head' }, el('span', { class: 'step', 'aria-hidden': 'true' }, '02'), el('h2', { id: 'match-heading' }, 'Clean titles')),
    el(
      'div',
      { class: 'panel-body' },
      el(
        'p',
        { class: 'panel-text' },
        'Checks each track’s title, artist and ISRC on MusicBrainz, an open music database, to confirm the right version. About one track per second. Your own choices are kept on re-run.',
      ),
    ),
    el('div', { class: 'panel-controls' }, el('div', { class: 'panel-meter' }, el('div', { class: 'panel-meter-row' }, count, chip), bar), status, el('div', { class: 'panel-actions' }, start, cancel)),
  );

  let running = false;

  function idle(): void {
    running = false;
    lock.set('Matching', false);
    const all = tracks();
    const pending = all.filter(needsSearch).length;
    const matched = all.filter((t) => t.bestCandidate).length;
    start.textContent = pending > 0 ? `Match ${pending.toLocaleString()} track${pending === 1 ? '' : 's'}` : 'Re-run matching';
    start.dataset['scope'] = pending > 0 ? 'unmatched' : 'all';
    start.disabled = all.length === 0 || lock.blocks('Matching');
    start.hidden = false;
    cancel.hidden = true;
    [chip.dataset['status'], chip.textContent] = matchState(all);
    bar.dataset['state'] = 'idle';
    bar.setAttribute('aria-label', 'Tracks matched');
    bar.max = Math.max(all.length, 1);
    bar.value = matched;
    count.removeAttribute('aria-hidden');
    count.textContent = `${matched.toLocaleString()} of ${all.length.toLocaleString()} tracks matched`;
    onCurrent(null);
  }

  function show(p: MatchProgress): void {
    if (p.track) onTrack(p.track);
    if (p.state === 'running') {
      running = true;
      lock.set('Matching', true);
      start.hidden = true;
      cancel.hidden = false;
      cancel.disabled = false;
      chip.dataset['status'] = 'searching';
      chip.textContent = 'Matching';
      bar.dataset['state'] = 'running';
      bar.setAttribute('aria-label', 'Matching progress');
      bar.max = p.total;
      bar.value = p.done;
      const now = tracks().find((t) => t.id === p.currentTrackId);
      count.setAttribute('aria-hidden', 'true');
      count.textContent = `Matching… ${p.done} of ${p.total} tracks${now ? ` · ${now.title}` : ''}`;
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
    start.disabled = true; // no double start while the request is in flight
    lock.set('Matching', true);
    try {
      const total = await window.api.matching.start({ projectId, scope });
      if (total > 0) return show({ projectId, state: 'running', done: 0, total, currentTrackId: null, track: null, message: null });
      idle();
      status.textContent = 'Every track already has your decision. Use a track’s details to undo one.';
    } catch (e) {
      idle();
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
    /** Refresh the button label and card state after a manual decision or a new import. */
    refresh(): void {
      if (!running) idle();
    },
  };
}
