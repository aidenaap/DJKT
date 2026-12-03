import type { Candidate, ScoreReason, Track } from '../../shared/types/api';
import { DOWNLOAD_STATUS_LABELS } from '../../shared/constants/download-status';
import { el, errorMessage } from './dom';
import { icon } from './icons';
import { formatDuration, statusBadge, unknown } from './track-table';

const SIGN: Record<ScoreReason['kind'], string> = { match: '✓', partial: '≈', miss: '✗', penalty: '!', bonus: '+' };

function reasonItem(r: ScoreReason): HTMLLIElement {
  const points = r.points > 0 ? `+${r.points}` : String(r.points);
  return el(
    'li',
    { class: 'reason', 'data-kind': r.kind },
    el('span', { 'aria-hidden': 'true', class: 'reason-sign' }, SIGN[r.kind]),
    r.kind === 'penalty' ? el('strong', {}, `Warning: ${r.label}`) : r.label,
    el('span', { class: 'ml-auto tabular-nums' }, points),
  );
}

const STATUS_HELP: Partial<Record<Track['matchStatus'], string>> = {
  'needs-choice': 'Two or more candidates scored almost the same but look like different versions. Choose one.',
  review: 'The best candidate is likely right but has differences. Check the reasons below.',
  low: 'No candidate fits well. Pick one only if you recognize it.',
  unavailable: 'No acceptable candidate was found through MusicBrainz. It may still exist elsewhere.',
  pending: 'This track has not been searched yet. Run matching to find candidates.',
};

interface Options {
  projectId: number;
  onChange: (track: Track) => void;
}

const DOWNLOAD_HELP: Record<NonNullable<Track['download']>['status'], string> = {
  done: 'The audio of this video is saved in this project\'s subfolder of your base library folder.',
  'needs-review': 'This video scored below the review score, so it was not downloaded. Watch it to check, then download it if it is the right recording.',
  'not-found': 'No YouTube video was close enough to this track.',
  failed: 'The last search or download failed.',
};

/** Modal with the original metadata, every stored candidate, its score breakdown and the manual decisions. */
export function openMatchDetails(initial: Track, { projectId, onChange }: Options): void {
  let track = initial;
  const dialog = el('dialog', { class: 'match-dialog scrollbar-slim', 'aria-labelledby': 'match-title' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'font-semibold' });
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());

  async function act(fn: () => Promise<Track>, done: string): Promise<void> {
    try {
      track = await fn();
      onChange(track);
      await render();
      status.textContent = done;
    } catch (e) {
      status.textContent = errorMessage(e);
    }
  }

  function candidateCard(c: Candidate, i: number): HTMLLIElement {
    const id = `candidate-${c.id}`;
    const meta = [c.album, c.releaseYear ? String(c.releaseYear) : null, c.durationMs === null ? null : formatDuration(c.durationMs)].filter(Boolean).join(' · ');
    const use = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-describedby': id }, c.selected && track.matchManual ? 'Your choice' : 'Use this match');
    use.disabled = c.selected && track.matchManual;
    use.addEventListener('click', () => void act(() => window.api.matching.select({ trackId: track.id, candidateId: c.id }), `Matched to “${c.title}”.`));
    return el(
      'li',
      { class: 'candidate', ...(c.selected ? { 'data-selected': 'true' } : {}) },
      el(
        'div',
        { class: 'flex flex-wrap items-baseline gap-x-4' },
        el('h4', { id, class: 'font-condensed text-xl font-bold' }, `${i + 1}. ${c.title}`),
        el('span', {}, c.artist),
        el('span', { class: 'ml-auto font-bold tabular-nums' }, `Score ${c.score} of 100`),
      ),
      el('p', { class: 'text-ink-soft' }, meta || 'No release details', c.versionLabel ? ` · Version: ${c.versionLabel}` : '', c.selected ? ' · Current match' : ''),
      el('ul', { class: 'flex flex-col gap-1', 'aria-label': `Score reasons for ${c.title}` }, ...c.reasons.map(reasonItem)),
      el(
        'div',
        { class: 'flex flex-wrap items-center gap-4' },
        use,
        el('a', { href: c.sourceUrl, target: '_blank', rel: 'noopener noreferrer', class: 'text-link' }, 'Open in MusicBrainz', el('span', { class: 'sr-only' }, ' (opens in your browser)')),
      ),
    );
  }

  function downloadSection(): HTMLElement | null {
    const d = track.download;
    if (!d) return null;
    const s = d.source;
    const download = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, d.status === 'failed' ? 'Try again' : 'Download this video');
    download.addEventListener('click', async () => {
      try {
        await window.api.downloads.start({ projectId, trackId: track.id });
        status.textContent = 'Download started. The Audio column shows when it is done.';
      } catch (e) {
        status.textContent = errorMessage(e);
      }
    });
    const reveal = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Show in folder');
    reveal.addEventListener('click', () => void window.api.downloads.reveal(track.id).catch((e: unknown) => (status.textContent = errorMessage(e))));
    const meta = s ? [`Score ${s.score} of 100`, s.durationMs === null ? null : formatDuration(s.durationMs)].filter(Boolean).join(' · ') : '';
    return el(
      'section',
      { 'aria-labelledby': 'youtube-heading', class: 'flex flex-col gap-3' },
      el('h3', { id: 'youtube-heading', class: 'font-condensed text-xl font-bold' }, 'YouTube source'),
      el('p', {}, el('span', { class: 'status-badge', 'data-status': d.status }, DOWNLOAD_STATUS_LABELS[d.status])),
      el('p', { class: 'max-w-[68ch]' }, d.message ?? DOWNLOAD_HELP[d.status]),
      s ? el('p', {}, el('strong', {}, `${s.artist} – ${s.title}`), ` · ${meta}`) : null,
      s ? el('ul', { class: 'flex flex-col gap-1', 'aria-label': 'Score reasons for the YouTube video' }, ...s.reasons.map(reasonItem)) : null,
      d.filePath ? el('p', { class: 'break-all' }, `Saved to ${d.filePath}`) : null,
      el(
        'div',
        { class: 'flex flex-wrap items-center gap-4' },
        s && (d.status === 'needs-review' || d.status === 'failed') ? download : null,
        d.filePath ? reveal : null,
        s ? el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', class: 'text-link' }, 'Watch on YouTube', el('span', { class: 'sr-only' }, ' (opens in your browser)')) : null,
      ),
    );
  }

  function analysisSection(): HTMLElement | null {
    const a = track.analysis;
    if (!a) return null;
    const r = a.result;
    const seconds = (s: number) => `${s.toFixed(3)} s`;
    const percent = (c: number) => `${Math.round(c * 100)}%`;
    return el(
      'section',
      { 'aria-labelledby': 'analysis-heading-details', class: 'flex flex-col gap-3' },
      el('h3', { id: 'analysis-heading-details', class: 'font-condensed text-xl font-bold' }, 'BPM and key'),
      r
        ? el(
            'dl',
            { class: 'meta-list' },
            el('dt', {}, 'BPM'), el('dd', { class: 'tabular-nums' }, `${r.bpm.toFixed(2)} · grid confidence ${percent(r.bpmConfidence)}`),
            el('dt', {}, 'Key'), el('dd', { class: 'tabular-nums' }, `${r.key} (${r.camelot}) · confidence ${percent(r.keyConfidence)}`),
            el('dt', {}, 'First beat'), el('dd', { class: 'tabular-nums' }, seconds(r.grid.firstBeatSec)),
            el('dt', {}, 'First downbeat'), el('dd', { class: 'tabular-nums' }, `${seconds(r.grid.firstDownbeatSec)} · confidence ${percent(r.grid.downbeatConfidence)}`),
            el('dt', {}, 'File tags'), el('dd', {}, a.tagsWritten ? 'BPM and key saved in the MP3' : 'Not written; only MP3 tags are supported'),
          )
        : el('p', { class: 'max-w-[68ch]' }, a.message ?? 'Analysis failed.'),
      r?.lowConfidence ? el('p', { class: 'max-w-[68ch] font-semibold' }, 'The analyzer is unsure of this track’s tempo, beat grid or key. Check it by ear before relying on it.') : null,
    );
  }

  async function render(): Promise<void> {
    const candidates = await window.api.matching.candidates(track.id);
    const unavailable = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Mark as unavailable');
    unavailable.disabled = track.matchStatus === 'unavailable' && track.matchManual;
    unavailable.addEventListener('click', () => void act(() => window.api.matching.markUnavailable(track.id), 'Marked as unavailable.'));
    const undo = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Undo my choice');
    undo.addEventListener('click', () => void act(() => window.api.matching.reset(track.id), 'Returned to the automatic result.'));
    const close = el('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Close track details', title: 'Close' }, icon('close', 20));
    close.addEventListener('click', () => dialog.close());

    const help = track.matchStatus === 'failed' ? track.matchMessage : track.matchManual ? 'You decided this match. Re-running matching will keep it.' : STATUS_HELP[track.matchStatus];
    dialog.replaceChildren(
      el(
        'div',
        { class: 'flex flex-col gap-6' },
        el(
          'header',
          { class: 'drawer-head' },
          el('div', { class: 'flex min-w-0 flex-1 flex-col gap-2' }, el('h2', { id: 'match-title', class: 'break-words' }, track.title), el('p', { class: 'text-ink-soft' }, track.artist), el('p', {}, statusBadge(track)), help ? el('p', { class: 'max-w-[68ch] text-base' }, help) : null),
          close,
        ),
        el(
          'section',
          { 'aria-labelledby': 'original-heading', class: 'flex flex-col gap-2' },
          el('h3', { id: 'original-heading', class: 'font-condensed text-xl font-bold' }, 'From your playlist'),
          el(
            'dl',
            { class: 'meta-list' },
            el('dt', {}, 'Position'), el('dd', { class: 'tabular-nums' }, String(track.position)),
            el('dt', {}, 'Artist'), el('dd', {}, track.artist || unknown()),
            el('dt', {}, 'Album'), el('dd', {}, track.album ?? unknown()),
            el('dt', {}, 'Duration'), el('dd', { class: 'tabular-nums' }, track.durationMs === null ? unknown() : formatDuration(track.durationMs)),
            el('dt', {}, 'ISRC'), el('dd', { class: 'tabular-nums' }, track.isrc ?? unknown()),
          ),
        ),
        el(
          'section',
          { 'aria-labelledby': 'candidates-heading', class: 'flex flex-col gap-4' },
          el('h3', { id: 'candidates-heading', class: 'font-condensed text-xl font-bold' }, candidates.length ? `Candidates (${candidates.length})` : 'Candidates'),
          candidates.length
            ? el('ol', { class: 'flex flex-col gap-4' }, ...candidates.map(candidateCard))
            : el('p', { class: 'text-ink-soft' }, 'No candidates stored for this track.'),
        ),
        downloadSection(),
        analysisSection(),
        status,
        el('div', { class: 'flex flex-wrap gap-3' }, unavailable, track.matchManual ? undo : null),
      ),
    );
  }

  void render().then(() => {
    dialog.showModal();
    dialog.querySelector<HTMLElement>('#match-title')?.setAttribute('tabindex', '-1');
    dialog.querySelector<HTMLElement>('#match-title')?.focus();
  });
}
