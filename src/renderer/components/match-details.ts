import type { Candidate, ScoreReason, Track } from '../../shared/types/api';
import { DOWNLOAD_STATUS_LABELS } from '../../shared/constants/download-status';
import { KEYS, type KeyName } from '../../shared/constants/keys';
import { openCueEditor } from './cue-editor';
import { el, errorMessage } from './dom';
import { icon } from './icons';
import { lockMessage, type RunLock } from './run-lock';
import { formatDuration, statusBadge, unknown } from './track-table';

/** Compact table of score reasons inside a "View scoring breakdown" dropdown. */
function breakdown(reasons: ScoreReason[], label: string): HTMLDetailsElement {
  const RESULT: Record<ScoreReason['kind'], string> = { match: 'Match', partial: 'Partial', miss: 'Miss', penalty: 'Warning', bonus: 'Bonus' };
  return el(
    'details',
    { class: 'breakdown' },
    el('summary', {}, 'View scoring breakdown'),
    el(
      'table',
      { class: 'breakdown-table' },
      el('caption', { class: 'sr-only' }, `Score reasons for ${label}`),
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Check'), el('th', { scope: 'col' }, 'Result'), el('th', { scope: 'col', class: 'num' }, 'Points'))),
      el(
        'tbody',
        {},
        ...reasons.map((r) =>
          el('tr', { 'data-kind': r.kind }, el('td', {}, r.label), el('td', {}, RESULT[r.kind]), el('td', { class: 'num' }, r.points > 0 ? `+${r.points}` : String(r.points))),
        ),
      ),
    ),
  );
}

const passed = (reasons: ScoreReason[]) => {
  const ok = reasons.filter((r) => r.kind === 'match' || r.kind === 'bonus').length;
  return ok === reasons.length ? `All ${reasons.length} checks passed` : `${ok} of ${reasons.length} checks passed`;
};

/** Small label over a bold value, for the card grids. */
const fact = (label: string, value: Node | string) => el('div', { class: 'detail-fact' }, el('dt', {}, label), el('dd', {}, value));

/** A 1-10 score as text plus a ten-step bar; the bar is decoration, the text carries the value. */
function score(value: number | undefined): Node | string {
  if (value === undefined) return el('span', { class: 'detail-muted font-normal' }, 'Run step 04 again');
  const bar = el('span', { class: 'score-bar', 'aria-hidden': 'true' }, ...Array.from({ length: 10 }, (_, i) => el('span', i < value ? { 'data-on': '' } : {})));
  return el('span', { class: 'score' }, `${value} / 10`, bar);
}

/** A card with a heading row: title on the left, an optional badge or note on the right. */
function card(id: string, title: string, aside: Node | string | null, ...children: (Node | null)[]): HTMLElement {
  return el(
    'section',
    { 'aria-labelledby': id, class: 'detail-card' },
    el('div', { class: 'detail-card-head' }, el('h3', { id }, title), aside ? el('span', { class: 'detail-aside' }, aside) : null),
    ...children,
  );
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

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
  /** While a step runs, the panel's actions are disabled. */
  lock: RunLock;
}

const DOWNLOAD_HELP: Record<NonNullable<Track['download']>['status'], string> = {
  done: 'The audio of this video is saved in this project\'s subfolder of your base library folder.',
  'needs-review': 'This video scored below the review score, so it was not downloaded. Watch it to check, then download it if it is the right recording.',
  'not-found': 'No YouTube video was close enough to this track.',
  failed: 'The last search or download failed.',
};

/** Modal with the original metadata, every stored candidate, its score breakdown and the manual decisions. */
export function openMatchDetails(initial: Track, { projectId, onChange, lock }: Options): void {
  let track = initial;
  const dialog = el('dialog', { class: 'match-dialog scrollbar-brand', 'aria-labelledby': 'match-title' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'font-semibold' });
  document.body.append(dialog);
  const stopWatching = lock.onChange(() => void render());
  dialog.addEventListener('close', () => {
    stopWatching();
    dialog.remove();
  });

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

  function useButton(c: Candidate, cls: string): HTMLButtonElement {
    const mine = c.selected && track.matchManual;
    const use = el('button', { type: 'button', class: cls, 'aria-label': mine ? `Your choice: ${c.title}` : `Use this match: ${c.title}` }, mine ? 'Your choice' : 'Use this match');
    use.disabled = mine;
    use.addEventListener('click', () => void act(() => window.api.matching.select({ trackId: track.id, candidateId: c.id }), `Matched to “${c.title}”.`));
    return use;
  }

  const candidateMeta = (c: Candidate) =>
    [c.album, c.releaseYear ? String(c.releaseYear) : null, c.durationMs === null ? null : formatDuration(c.durationMs), c.versionLabel ? `Version: ${c.versionLabel}` : null]
      .filter(Boolean)
      .join(' · ') || 'No release details';

  const musicBrainzLink = (c: Candidate) =>
    el('a', { href: c.sourceUrl, target: '_blank', rel: 'noopener noreferrer', class: 'text-link text-sm' }, 'Open in MusicBrainz', el('span', { class: 'sr-only' }, ' (opens in your browser)'));

  /** The current match, or the top-ranked candidate, with the main action. */
  function bestCard(best: Candidate | undefined, rank: number): HTMLElement {
    if (!best) return card('best-heading', 'Best candidate', null, el('p', { class: 'detail-muted' }, 'No candidates stored for this track.'));
    return card(
      'best-heading',
      'Best candidate',
      el('span', { class: 'score-pill' }, `${best.score} / 100`),
      el(
        'div',
        { class: 'detail-inset' },
        el('div', { class: 'flex items-baseline gap-3' }, el('p', { class: 'detail-title' }, best.title), el('span', { class: 'detail-rank' }, best.selected ? 'CURRENT MATCH' : `#${rank} MATCH`)),
        el('p', { class: 'detail-muted' }, `${best.artist} · ${candidateMeta(best)}`),
        el('p', { class: 'detail-muted' }, passed(best.reasons)),
        useButton(best, 'btn btn-primary w-full'),
        el('div', { class: 'flex flex-wrap items-center justify-between gap-3' }, breakdown(best.reasons, best.title), musicBrainzLink(best)),
      ),
    );
  }

  /** Every other candidate, collapsed by default. */
  function othersCard(others: Candidate[]): HTMLElement {
    return el(
      'details',
      { class: 'detail-card others' },
      el('summary', { class: 'detail-card-head' }, el('h3', {}, 'Other candidates'), el('span', { class: 'detail-aside' }, `${others.length} result${others.length === 1 ? '' : 's'}`)),
      others.length
        ? el(
            'ol',
            { class: 'flex flex-col gap-3' },
            ...others.map((c) =>
              el(
                'li',
                { class: 'detail-inset' },
                el('div', { class: 'flex items-baseline gap-3' }, el('p', { class: 'detail-title' }, c.title), el('span', { class: 'score-pill ml-auto' }, `${c.score} / 100`)),
                el('p', { class: 'detail-muted' }, `${c.artist} · ${candidateMeta(c)}`),
                el('div', { class: 'flex flex-wrap items-center gap-3' }, useButton(c, 'btn btn-secondary btn-sm'), musicBrainzLink(c)),
                breakdown(c.reasons, c.title),
              ),
            ),
          )
        : el('p', { class: 'detail-muted' }, 'No additional candidates.'),
    );
  }

  /** YouTube source and file, with Mark as unavailable as this card's prominent action. */
  function youtubeCard(): HTMLElement {
    const d = track.download;
    const s = d?.source ?? null;
    const unavailable = el('button', { type: 'button', class: 'btn btn-danger w-full' }, track.matchStatus === 'unavailable' && track.matchManual ? 'Marked as unavailable' : 'Mark as unavailable');
    unavailable.disabled = track.matchStatus === 'unavailable' && track.matchManual;
    unavailable.addEventListener('click', () => void act(() => window.api.matching.markUnavailable(track.id), 'Marked as unavailable.'));
    const undo = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Undo my choice');
    undo.addEventListener('click', () => void act(() => window.api.matching.reset(track.id), 'Returned to the automatic result.'));
    const download = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, d?.status === 'failed' ? 'Try again' : 'Download this video');
    download.addEventListener('click', async () => {
      try {
        await window.api.downloads.start({ projectId, trackId: track.id });
        status.textContent = 'Download started. The Audio column shows when it is done.';
      } catch (e) {
        status.textContent = errorMessage(e);
      }
    });
    const reveal = el('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Show file in folder', title: 'Show in folder' }, icon('folder', 18));
    reveal.addEventListener('click', () => void window.api.downloads.reveal(track.id).catch((e: unknown) => (status.textContent = errorMessage(e))));

    return card(
      'youtube-heading',
      'YouTube source',
      d ? el('span', { class: 'status-badge', 'data-status': d.status }, DOWNLOAD_STATUS_LABELS[d.status]) : null,
      d?.filePath
        ? el(
            'div',
            { class: 'detail-file' },
            el('span', { class: 'art' }, icon('music')),
            el('div', { class: 'min-w-0 flex-1' }, el('p', { class: 'detail-title truncate', title: d.filePath }, fileName(d.filePath)), el('p', { class: 'detail-muted' }, [s?.durationMs == null ? null : formatDuration(s.durationMs), 'Local file'].filter(Boolean).join(' · '))),
            reveal,
          )
        : null,
      el('p', { class: 'detail-muted' }, d ? (d.message ?? DOWNLOAD_HELP[d.status]) : 'Not downloaded yet. Run Audio Downloads to find a YouTube source.'),
      s
        ? el(
            'div',
            { class: 'detail-rule flex flex-col gap-2' },
            el('div', { class: 'flex items-baseline justify-between gap-3' }, el('span', { class: 'detail-muted' }, 'Source verification'), el('strong', { class: 'tabular-nums' }, `${s.score} / 100`)),
            el('p', { class: 'detail-muted truncate', title: `${s.artist} – ${s.title}` }, `${s.artist} – ${s.title}`),
            el(
              'div',
              { class: 'flex flex-wrap items-center justify-between gap-3' },
              breakdown(s.reasons, 'the YouTube video'),
              el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', class: 'text-link text-sm' }, 'Watch on YouTube', el('span', { class: 'sr-only' }, ' (opens in your browser)')),
            ),
            s && d && (d.status === 'needs-review' || d.status === 'failed') ? el('div', {}, download) : null,
          )
        : null,
      el('div', { class: 'detail-rule flex flex-col gap-2' }, unavailable, track.matchManual ? el('div', {}, undo) : null),
    );
  }

  /** BPM and key the user can fix, or confirm as right, when the analyzer was unsure or wrong. */
  function analysisEditor(r: NonNullable<NonNullable<Track['analysis']>['result']>): HTMLElement {
    const bpm = el('input', { id: 'edit-bpm', type: 'number', min: '40', max: '250', step: '0.01', class: 'field-input w-32', 'aria-describedby': 'edit-bpm-error' });
    bpm.value = String(Math.round(r.bpm * 100) / 100);
    const key = el('select', { id: 'edit-key', class: 'field-input w-40' }, ...KEYS.map(([k, c]) => el('option', { value: k }, `${k} (${c})`)));
    key.value = r.key;
    const error = el('p', { id: 'edit-bpm-error', class: 'field-error' });
    const half = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Half');
    const double = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Double');
    half.addEventListener('click', () => (bpm.value = String(Math.round((Number(bpm.value) / 2) * 100) / 100)));
    double.addEventListener('click', () => (bpm.value = String(Math.round(Number(bpm.value) * 2 * 100) / 100)));
    const save = el('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, r.lowConfidence ? 'Save and clear Check' : 'Save');
    const form = el(
      'form',
      { class: 'flex flex-col gap-3', novalidate: '' },
      el('h4', { class: 'font-condensed text-lg font-bold' }, r.lowConfidence ? 'Fix or confirm' : 'Fix BPM or key'),
      el(
        'div',
        { class: 'flex flex-wrap items-end gap-4' },
        el('div', { class: 'flex flex-col gap-1' }, el('label', { for: 'edit-bpm', class: 'font-semibold' }, 'BPM'), bpm),
        el('div', { class: 'flex gap-2' }, half, double),
        el('div', { class: 'flex flex-col gap-1' }, el('label', { for: 'edit-key', class: 'font-semibold' }, 'Key'), key),
      ),
      error,
      el('p', { class: 'max-w-[68ch] text-sm text-ink-soft' }, 'Saved values replace the analysis in the app, the MP3 tags and the export. The beat grid keeps its first beat.'),
      el('div', {}, save),
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const value = Number(bpm.value);
      const message = bpm.value === '' || !(value >= 40 && value <= 250) ? 'Enter a BPM from 40 to 250.' : '';
      error.textContent = message;
      if (message) {
        bpm.setAttribute('aria-invalid', 'true');
        return bpm.focus();
      }
      bpm.removeAttribute('aria-invalid');
      void act(() => window.api.analysis.edit({ trackId: track.id, bpm: value, key: key.value as KeyName }), `Saved ${Math.round(value)} BPM in ${key.value}.`);
    });
    return form;
  }

  function analysisCard(): HTMLElement | null {
    const a = track.analysis;
    if (!a) return null;
    const r = a.result;
    const seconds = (x: number) => `${x.toFixed(3)} s`;
    const percent = (c: number) => `${Math.round(c * 100)}%`;
    return card(
      'analysis-heading-details',
      'BPM, key and energy',
      r?.lowConfidence ? el('span', { class: 'status-badge', 'data-status': 'needs-review' }, 'Check') : r?.edited ? el('span', { class: 'status-badge', 'data-status': 'done' }, 'Set by you') : null,
      r
        ? el(
            'dl',
            { class: 'detail-grid' },
            fact('BPM', `${Math.round(r.bpm)} · ${percent(r.bpmConfidence)}`),
            fact('Key', `${r.key} (${r.camelot}) · ${percent(r.keyConfidence)}`),
            fact('Energy', score(r.energy)),
            fact('Danceability', score(r.danceability)),
            fact('First beat', seconds(r.grid.firstBeatSec)),
            track.userDownbeatSec === null
              ? fact('First downbeat', `${seconds(r.grid.firstDownbeatSec)} · ${percent(r.grid.downbeatConfidence)}`)
              : fact('Bar 1', `${seconds(track.userDownbeatSec)} · set by you`),
            fact('File tags', a.tagsWritten ? 'Saved in the MP3' : 'MP3 only'),
          )
        : el('p', { class: 'detail-muted' }, a.message ?? 'Analysis failed.'),
      r?.lowConfidence ? el('p', { class: 'font-semibold' }, 'The analyzer is unsure of this track’s tempo, beat grid or key. Check it by ear, then fix it below or save it as it is.') : null,
      r ? el('div', { class: 'detail-rule' }, analysisEditor(r)) : null,
    );
  }

  /** Detected hot cues A-F and the sections they come from, with Check when the phrases were unclear. */
  function cuesCard(): HTMLElement | null {
    const cues = track.analysis?.result?.cues;
    if (!cues) return null;
    const mine = track.userCues;
    const edit = el('button', { type: 'button', class: 'btn btn-primary btn-sm', 'aria-haspopup': 'dialog' }, 'Edit cues');
    edit.disabled = !track.download?.filePath;
    edit.addEventListener('click', () =>
      openCueEditor(track, {
        onChange: (next) => {
          track = next;
          onChange(next);
          void render();
          status.textContent = next.userCues ? 'Cues saved. Export uses your cues.' : 'Back to the detected cues.';
        },
      }),
    );
    const at = (sec: number) => `${Math.floor(sec / 60)}:${(sec % 60).toFixed(1).padStart(4, '0')}`;
    const points = mine ?? cues.points;
    const hot = points.filter((p) => p.kind === 'hot');
    const withMemory = hot.filter((p) => p.memory).length;
    const memoryOnly = points.filter((p) => p.kind === 'memory').length;
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const memoryNote = `${plural(withMemory, 'hot cue')} also saved as memory cues, plus ${plural(memoryOnly, 'memory-only cue')}.`;
    return card(
      'cues-heading',
      'Cue points',
      mine
        ? el('span', { class: 'status-badge', 'data-status': 'done' }, 'Edited by you')
        : cues.lowConfidence
          ? el('span', { class: 'status-badge', 'data-status': 'needs-review' }, 'Check')
          : `${Math.round(cues.confidence * 100)}% confidence`,
      el(
        'ol',
        { class: 'cue-list' },
        ...hot.map((p) =>
          el(
            'li',
            { 'data-section': p.section },
            el('span', { class: 'cue-slot', 'aria-label': `Hot cue ${String.fromCharCode(65 + (p.slot ?? 0))}` }, String.fromCharCode(65 + (p.slot ?? 0))),
            el('span', { class: 'font-semibold' }, p.name),
            el('span', { class: 'ml-auto tabular-nums detail-muted' }, at(p.startSec)),
          ),
        ),
      ),
      el(
        'p',
        { class: 'detail-muted' },
        mine
          ? `${memoryNote} Your cues replace the detected ones in rekordbox.xml and stay when the track is analyzed again.`
          : `${memoryNote} All cues sit on downbeats and are exported to rekordbox.xml.`,
      ),
      el('div', {}, edit),
      !mine && cues.lowConfidence ? el('p', { class: 'font-semibold' }, 'The phrases in this track were unclear or no drop was found. Check the cues in your DJ software before playing it out.') : null,
    );
  }

  async function render(): Promise<void> {
    const candidates = await window.api.matching.candidates(track.id);
    const best = candidates.find((c) => c.selected) ?? candidates[0];
    const others = candidates.filter((c) => c !== best);
    const close = el('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Close track details', title: 'Close' }, icon('close', 20));
    close.addEventListener('click', () => dialog.close());
    const help = track.matchStatus === 'failed' ? track.matchMessage : track.matchManual ? 'You decided this match. Re-running matching will keep it.' : STATUS_HELP[track.matchStatus];

    dialog.replaceChildren(
      el(
        'div',
        { class: 'flex flex-col gap-4' },
        el('div', { class: 'drawer-bar' }, el('p', { class: 'flex items-center gap-2 font-semibold' }, icon('music'), 'Track Details'), close),
        el(
          'header',
          { class: 'drawer-head' },
          el('span', { class: 'art art-lg' }, icon('music', 24)),
          el(
            'div',
            { class: 'flex min-w-0 flex-1 flex-col gap-1' },
            el('h2', { id: 'match-title', class: 'break-words' }, track.title),
            el('p', { class: 'detail-muted' }, [track.artist, track.album].filter(Boolean).join(' · ')),
            el('p', {}, statusBadge(track)),
            help ? el('p', { class: 'max-w-[68ch] text-sm' }, help) : null,
          ),
        ),
        card(
          'original-heading',
          'Original track',
          `Playlist #${track.position}`,
          el(
            'dl',
            { class: 'detail-grid' },
            fact('Artist', track.artist || unknown()),
            fact('Duration', track.durationMs === null ? unknown() : formatDuration(track.durationMs)),
            fact('Album', track.album ?? unknown()),
            fact('ISRC', track.isrc ?? unknown()),
          ),
        ),
        bestCard(best, candidates.indexOf(best!) + 1),
        youtubeCard(),
        analysisCard(),
        cuesCard(),
        othersCard(others),
        status,
      ),
    );
    // A run in progress may change this track, so its actions wait until the run finishes. Links stay usable.
    const owner = lock.owner();
    if (owner) {
      for (const control of dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>('.detail-card :is(button, input, select)')) control.disabled = true;
      dialog.querySelector('.drawer-head')?.after(el('p', { class: 'run-note', role: 'status' }, lockMessage(owner)));
    }
  }

  void render().then(() => {
    dialog.showModal();
    dialog.querySelector<HTMLElement>('#match-title')?.setAttribute('tabindex', '-1');
    dialog.querySelector<HTMLElement>('#match-title')?.focus();
  });
}
