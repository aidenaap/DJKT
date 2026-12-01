import type { MatchStatus, Track } from '../../shared/types/api';
import { DOWNLOAD_STATUS_LABELS } from '../../shared/constants/download-status';
import { MATCH_STATUS_LABELS } from '../../shared/constants/match-status';
import { el } from './dom';

type SortKey = 'position' | 'title' | 'artist' | 'album' | 'durationMs' | 'matchStatus' | 'score';
export type StatusFilter = MatchStatus | 'all';

const COLUMNS: { key: SortKey; label: string; numeric?: boolean }[] = [
  { key: 'position', label: '#', numeric: true },
  { key: 'title', label: 'Track' },
  { key: 'artist', label: 'Artist' },
  { key: 'album', label: 'Album' },
  { key: 'durationMs', label: 'Duration', numeric: true },
  { key: 'matchStatus', label: 'Match status' },
  { key: 'score', label: 'Confidence', numeric: true },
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

function value(t: Track, key: SortKey): string | number | null {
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

interface Options {
  onOpen: (track: Track) => void;
}

/** Playlist review table. Sortable by column and filterable by match status; playlist order (#) is the default. */
export function createTrackTable(initial: Track[], { onOpen }: Options) {
  let tracks = initial;
  let sortKey: SortKey = 'position';
  let descending = false;
  let filter: StatusFilter = 'all';
  let currentId: number | null = null;
  let downloadingId: number | null = null;
  const tbody = el('tbody');
  const caption = el('caption', { class: 'sr-only' });
  const headerCells = COLUMNS.map((column) => {
    const button = el('button', { type: 'button', class: 'sort-button' }, column.label);
    button.addEventListener('click', () => {
      descending = sortKey === column.key ? !descending : false;
      sortKey = column.key;
      render();
    });
    return el('th', { scope: 'col', class: `py-2 pr-6 ${column.numeric ? 'tabular-nums' : ''}` }, button);
  });
  headerCells.splice(6, 0, el('th', { scope: 'col', class: 'py-2 pr-6' }, 'Best candidate'));
  headerCells.push(el('th', { scope: 'col', class: 'py-2 pl-6' }, 'Audio'));

  function row(t: Track): HTMLTableRowElement {
    const searching = t.id === currentId;
    const open = el('button', { type: 'button', class: 'row-link', 'aria-haspopup': 'dialog', 'data-track-id': String(t.id) }, t.title);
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
      { class: 'border-b border-ink/15 align-top', ...(searching ? { 'aria-busy': 'true' } : {}) },
      el('td', { class: 'py-2 pr-6 tabular-nums' }, String(t.position)),
      el('th', { scope: 'row', class: 'py-2 pr-6 text-left font-semibold' }, open),
      el('td', { class: 'py-2 pr-6' }, t.artist || unknown()),
      el('td', { class: 'py-2 pr-6' }, t.album ?? unknown()),
      el('td', { class: 'py-2 pr-6 tabular-nums' }, t.durationMs === null ? unknown() : formatDuration(t.durationMs)),
      el('td', { class: 'py-2 pr-6' }, searching ? el('span', { class: 'status-badge', 'data-status': 'searching' }, 'Searching…') : statusBadge(t)),
      el('td', { class: 'py-2 pr-6' }, best ? `${best.title} · ${best.artist}` : unknown()),
      el('td', { class: 'py-2 tabular-nums' }, best ? String(best.score) : unknown()),
      el('td', { class: 'py-2 pl-6' }, audio),
    );
  }

  function render(): void {
    const sortable = headerCells.filter((_c, i) => i !== 6 && i <= COLUMNS.length);
    COLUMNS.forEach((column, i) => {
      if (column.key === sortKey) sortable[i]!.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
      else sortable[i]!.removeAttribute('aria-sort');
    });
    const visible = filter === 'all' ? tracks : tracks.filter((t) => t.matchStatus === filter);
    const sorted = [...visible].sort((a, b) => (descending ? -1 : 1) * compare(a, b, sortKey));
    caption.textContent = `${filter === 'all' ? 'All tracks' : MATCH_STATUS_LABELS[filter]}: ${visible.length}. Select a column heading to sort, or a track title for match details.`;
    // Progress updates re-render rows; keep keyboard focus on the same track.
    const focused = (document.activeElement as HTMLElement | null)?.dataset['trackId'];
    tbody.replaceChildren(...sorted.map(row));
    if (focused) tbody.querySelector<HTMLElement>(`[data-track-id="${focused}"]`)?.focus();
  }

  render();
  const element = el(
    'table',
    { class: 'w-full border-collapse' },
    caption,
    el('thead', {}, el('tr', { class: 'border-b-2 border-ink text-left font-condensed' }, ...headerCells)),
    tbody,
  );

  return {
    element,
    setTracks(next: Track[]) {
      tracks = next;
      render();
    },
    setFilter(next: StatusFilter) {
      filter = next;
      render();
    },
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
