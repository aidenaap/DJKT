import type { DownloadStatus, MatchStatus, Track } from '../../shared/types/api';
import { DOWNLOAD_STATUS_LABELS } from '../../shared/constants/download-status';
import { MATCH_STATUS_LABELS } from '../../shared/constants/match-status';
import { el } from './dom';
import { icon } from './icons';

export type SortKey = 'position' | 'title' | 'artist' | 'album' | 'durationMs' | 'bpm' | 'key' | 'matchStatus' | 'score';
export type StatusFilter = MatchStatus | 'all';
/** 'none': no download record yet. */
export type AudioFilter = DownloadStatus | 'none' | 'all';
export interface TableView {
  query: string;
  match: StatusFilter;
  audio: AudioFilter;
}

/** `sort` makes the heading a sort button; `wide` columns give way in narrow windows. */
const COLUMNS: { label: string; sort?: SortKey; numeric?: boolean; wide?: boolean }[] = [
  { label: '#', sort: 'position', numeric: true },
  { label: 'Track', sort: 'title' },
  { label: 'Album', sort: 'album', wide: true },
  { label: 'Duration', sort: 'durationMs', numeric: true, wide: true },
  { label: 'BPM', sort: 'bpm', numeric: true },
  { label: 'Key', sort: 'key' },
  { label: 'Match', sort: 'matchStatus' },
  { label: 'Best match', wide: true },
  { label: 'Score', sort: 'score', numeric: true },
  { label: 'Audio' },
];

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Visible dash, read as "Unknown" by screen readers. */
export const unknown = () => el('span', {}, el('span', { 'aria-hidden': 'true' }, '—'), el('span', { class: 'sr-only' }, 'Unknown'));

/** "Marked unavailable" when the user said so; otherwise the status label. */
export const statusLabel = (t: Track) => (t.matchStatus === 'unavailable' && t.matchManual ? 'Marked unavailable' : MATCH_STATUS_LABELS[t.matchStatus]);

export const statusBadge = (t: Track) => el('span', { class: 'status-badge', 'data-status': t.matchStatus }, statusLabel(t));

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Camelot order: 1A, 1B, 2A … 12B, so compatible keys sort together. */
const camelotRank = (code: string) => Number.parseInt(code, 10) * 2 + (code.endsWith('B') ? 1 : 0);

function value(t: Track, key: SortKey): string | number | null {
  const result = t.analysis?.result;
  if (key === 'bpm') return result?.bpm ?? null;
  if (key === 'key') return result ? camelotRank(result.camelot) : null;
  if (key === 'score') return t.bestCandidate?.score ?? null;
  if (key === 'matchStatus') return statusLabel(t);
  return t[key];
}

function compare(a: Track, b: Track, key: SortKey): number {
  const x = value(a, key);
  const y = value(b, key);
  if (x === y) return a.position - b.position;
  if (x === null || x === '') return 1; // missing values sort last
  if (y === null || y === '') return -1;
  return typeof x === 'number' ? x - (y as number) : collator.compare(x, String(y));
}

/** Search and both filters apply together. */
function matches(t: Track, { query, match, audio }: TableView): boolean {
  if (match !== 'all' && t.matchStatus !== match) return false;
  if (audio !== 'all' && (t.download?.status ?? 'none') !== audio) return false;
  const q = query.trim().toLocaleLowerCase();
  return !q || [t.title, t.artist, t.album, t.isrc].some((v) => v?.toLocaleLowerCase().includes(q));
}

/** A badge that opens the track's details, like the title does. */
function badgeButton(t: Track, badge: HTMLElement, onOpen: (track: Track) => void): HTMLButtonElement {
  const button = el('button', { type: 'button', class: 'badge-button', 'aria-haspopup': 'dialog', 'aria-label': `${badge.textContent}: open details for ${t.title}` }, badge);
  button.addEventListener('click', () => onOpen(t));
  return button;
}

/** Camelot code and key name, with a Check badge (opens details to fix it) when the analyzer was unsure. */
function keyCell(t: Track, onOpen: (track: Track) => void): Node {
  const result = t.analysis?.result;
  if (t.analysis?.status === 'failed') {
    const reason = t.analysis.message ?? 'Unknown error.';
    return el('span', { class: 'status-badge', 'data-status': 'failed', title: reason }, 'Failed', el('span', { class: 'sr-only' }, `: ${reason}`));
  }
  if (!result) return unknown();
  return el(
    'div',
    { class: 'track-text' },
    el('span', { class: 'whitespace-nowrap tabular-nums' }, `${result.camelot} · ${result.key}`),
    result.lowConfidence
      ? badgeButton(t, el('span', { class: 'status-badge', 'data-status': 'needs-review', title: 'The analyzer is unsure of this track’s BPM, beat grid or key. Check it by ear, then fix or confirm it.' }, 'Check'), onOpen)
      : null,
  );
}

/** Title over a muted second line, both truncated with the full value on hover. */
const twoLine = (top: Node, sub: string) =>
  el('div', { class: 'track-text' }, top, sub ? el('span', { class: 'track-sub truncate', title: sub }, sub) : el('span', { class: 'track-sub' }, unknown()));

interface Options {
  onOpen: (track: Track) => void;
  /** After every render: rows shown, total, and the active sort, so the toolbar can follow. */
  onRender: (shown: number, total: number, sortKey: SortKey) => void;
}

/** Playlist table. Sortable, searchable and filterable; playlist order (#) is the default. */
export function createTrackTable(initial: Track[], { onOpen, onRender }: Options) {
  let tracks = initial;
  let sortKey: SortKey = 'position';
  let descending = false;
  let view: TableView = { query: '', match: 'all', audio: 'all' };
  let currentId: number | null = null;
  let downloadingId: number | null = null;
  const tbody = el('tbody');
  const caption = el('caption', { class: 'sr-only' });
  const headerCells = COLUMNS.map((column) => {
    const cls = [column.numeric ? 'num' : '', column.wide ? 'col-wide' : ''].join(' ');
    if (!column.sort) return el('th', { scope: 'col', class: cls }, column.label);
    const key = column.sort;
    const button = el('button', { type: 'button', class: 'sort-button' }, column.label);
    button.addEventListener('click', () => setSort(key, sortKey === key ? !descending : false));
    return el('th', { scope: 'col', class: cls, 'data-sort': key }, button);
  });

  function setSort(key: SortKey, desc: boolean): void {
    sortKey = key;
    descending = desc;
    render();
  }

  function row(t: Track): HTMLTableRowElement {
    const searching = t.id === currentId;
    const open = el('button', { type: 'button', class: 'row-link truncate', 'aria-haspopup': 'dialog', 'data-track-id': String(t.id), title: t.title }, t.title);
    open.addEventListener('click', () => onOpen(t));
    const best = t.bestCandidate;
    const audio =
      t.id === downloadingId
        ? el('span', { class: 'status-badge', 'data-status': 'searching' }, 'Downloading…')
        : t.download
          ? el('span', { class: 'status-badge', 'data-status': t.download.status }, DOWNLOAD_STATUS_LABELS[t.download.status])
          : unknown();
    return el(
      'tr',
      searching ? { 'aria-busy': 'true' } : {},
      el('td', { class: 'num text-ink-soft' }, String(t.position)),
      el('th', { scope: 'row' }, el('div', { class: 'track-cell' }, el('span', { class: 'art' }, icon('music')), twoLine(open, t.artist))),
      el('td', { class: 'col-wide' }, t.album ? el('span', { class: 'track-sub line-clamp-2', title: t.album }, t.album) : unknown()),
      el('td', { class: 'num col-wide' }, t.durationMs === null ? unknown() : formatDuration(t.durationMs)),
      el('td', { class: 'num' }, t.analysis?.result ? String(Math.round(t.analysis.result.bpm)) : unknown()),
      el('td', {}, keyCell(t, onOpen)),
      el('td', {}, searching ? el('span', { class: 'status-badge', 'data-status': 'searching' }, 'Searching…') : badgeButton(t, statusBadge(t), onOpen)),
      el('td', { class: 'col-wide' }, best ? twoLine(el('span', { class: 'truncate', title: best.title }, best.title), best.artist) : unknown()),
      el('td', { class: 'num' }, best ? String(best.score) : unknown()),
      el('td', {}, audio),
    );
  }

  function render(): void {
    for (const th of headerCells) {
      if (th.dataset['sort'] === sortKey) th.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
      else th.removeAttribute('aria-sort');
    }
    const visible = tracks.filter((t) => matches(t, view));
    const sorted = [...visible].sort((a, b) => (descending ? -1 : 1) * compare(a, b, sortKey));
    caption.textContent = `${visible.length} of ${tracks.length} tracks shown. Select a column heading to sort, or a track title or status for its details.`;
    // Progress updates re-render rows; keep keyboard focus on the same track.
    const focused = (document.activeElement as HTMLElement | null)?.dataset['trackId'];
    tbody.replaceChildren(
      ...(sorted.length ? sorted.map(row) : [el('tr', {}, el('td', { colspan: String(COLUMNS.length), class: 'empty' }, 'No tracks match your search and filters.'))]),
    );
    if (focused) tbody.querySelector<HTMLElement>(`[data-track-id="${focused}"]`)?.focus();
    onRender(visible.length, tracks.length, sortKey);
  }

  const element = el('table', { class: 'data-table' }, caption, el('thead', {}, el('tr', {}, ...headerCells)), tbody);
  render();

  return {
    element,
    setTracks(next: Track[]) {
      tracks = next;
      render();
    },
    setView(next: TableView) {
      view = next;
      render();
    },
    setSort,
    setCurrent(trackId: number | null) {
      currentId = trackId;
      render();
    },
    setDownloading(trackId: number | null) {
      downloadingId = trackId;
      render();
    },
  };
}
