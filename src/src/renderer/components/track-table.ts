import type { Track } from '../../shared/types/api';
import { el } from './dom';

type SortKey = 'position' | 'title' | 'artist' | 'album' | 'durationMs';

const COLUMNS: { key: SortKey; label: string; numeric?: boolean }[] = [
  { key: 'position', label: '#', numeric: true },
  { key: 'title', label: 'Track' },
  { key: 'artist', label: 'Artist' },
  { key: 'album', label: 'Album' },
  { key: 'durationMs', label: 'Duration', numeric: true },
];

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Visible dash, read as "Unknown" by screen readers. */
const unknown = () => el('span', {}, el('span', { 'aria-hidden': 'true' }, '—'), el('span', { class: 'sr-only' }, 'Unknown'));

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function compare(a: Track, b: Track, key: SortKey): number {
  const x = a[key];
  const y = b[key];
  if (x === y) return a.position - b.position;
  if (x === null || x === '') return 1; // missing values sort last
  if (y === null || y === '') return -1;
  return typeof x === 'number' ? x - (y as number) : collator.compare(x, String(y));
}

/** Playlist review table. Sortable by column; playlist order (#) is the default. Matching columns arrive in Phase 3. */
export function createTrackTable(tracks: Track[]): HTMLTableElement {
  let sortKey: SortKey = 'position';
  let descending = false;
  const tbody = el('tbody');
  const headerCells = COLUMNS.map((column) => {
    const button = el('button', { type: 'button', class: 'sort-button' }, column.label);
    button.addEventListener('click', () => {
      descending = sortKey === column.key ? !descending : false;
      sortKey = column.key;
      render();
    });
    return el('th', { scope: 'col', class: `py-2 pr-6 ${column.numeric ? 'tabular-nums' : ''}` }, button);
  });

  function render(): void {
    COLUMNS.forEach((column, i) => {
      if (column.key === sortKey) headerCells[i]!.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
      else headerCells[i]!.removeAttribute('aria-sort');
    });
    const sorted = [...tracks].sort((a, b) => (descending ? -1 : 1) * compare(a, b, sortKey));
    tbody.replaceChildren(
      ...sorted.map((t) =>
        el(
          'tr',
          { class: 'border-b border-ink/15 align-top' },
          el('td', { class: 'py-2 pr-6 tabular-nums' }, String(t.position)),
          el('th', { scope: 'row', class: 'py-2 pr-6 text-left font-semibold' }, t.title),
          el('td', { class: 'py-2 pr-6' }, t.artist || unknown()),
          el('td', { class: 'py-2 pr-6' }, t.album ?? unknown()),
          el('td', { class: 'py-2 pr-6 tabular-nums' }, t.durationMs === null ? unknown() : formatDuration(t.durationMs)),
          el('td', { class: 'py-2 text-ink-soft' }, 'Not matched yet'),
        ),
      ),
    );
  }

  render();
  return el(
    'table',
    { class: 'w-full border-collapse' },
    el('caption', { class: 'sr-only' }, 'Imported tracks. Select a column heading to sort.'),
    el(
      'thead',
      {},
      el(
        'tr',
        { class: 'border-b-2 border-ink text-left font-condensed' },
        ...headerCells,
        el('th', { scope: 'col', class: 'py-2' }, 'Match status'),
      ),
    ),
    tbody,
  );
}
