import type { DownloadStatus, MatchStatus, Track } from '../../shared/types/api';
import { DOWNLOAD_STATUS_LABELS } from '../../shared/constants/download-status';
import { MATCH_STATUS_LABELS, MATCH_STATUS_ORDER } from '../../shared/constants/match-status';
import { el } from './dom';
import type { AudioFilter, SortKey, StatusFilter, TableView } from './track-table';

const SORT_LABELS: Record<SortKey, string> = {
  position: 'Playlist order',
  title: 'Title',
  artist: 'Artist',
  album: 'Album',
  durationMs: 'Duration',
  bpm: 'BPM',
  key: 'Key (Camelot)',
  matchStatus: 'Match status',
  score: 'Score',
};

const AUDIO_ORDER: (DownloadStatus | 'none')[] = ['done', 'needs-review', 'not-found', 'failed', 'none'];
const AUDIO_LABELS: Record<DownloadStatus | 'none', string> = { ...DOWNLOAD_STATUS_LABELS, none: 'Not downloaded yet' };

interface Options {
  tracks: () => Track[];
  /** Show the audio filter even before any track has a download record. */
  showAudio: boolean;
  onView: (view: TableView) => void;
  onSort: (key: SortKey) => void;
}

function field(id: string, label: string, control: HTMLElement): HTMLElement {
  return el('div', { class: 'toolbar-field' }, el('label', { for: id }, label), control);
}

/** Search, match and audio filters, and sort for the playlist table. Filters combine. */
export function createPlaylistToolbar({ tracks, showAudio, onView, onSort }: Options) {
  const search = el('input', { id: 'track-search', type: 'search', class: 'field-input w-64', placeholder: 'Title, artist, album or ISRC', autocomplete: 'off' });
  const match = el('select', { id: 'status-filter', class: 'field-input' });
  const audio = el('select', { id: 'audio-filter', class: 'field-input' });
  const sort = el('select', { id: 'track-sort', class: 'field-input' }, ...Object.entries(SORT_LABELS).map(([k, v]) => el('option', { value: k }, v)));
  const clear = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', hidden: '' }, 'Clear filters');
  const result = el('p', { role: 'status', 'aria-live': 'polite', class: 'ml-auto self-center text-sm text-ink-soft tabular-nums' });
  const audioField = field('audio-filter', 'Audio', audio);

  const current = (): TableView => ({ query: search.value, match: (match.value || 'all') as StatusFilter, audio: (audio.value || 'all') as AudioFilter });
  function apply(): void {
    const v = current();
    search.classList.toggle('is-active', v.query.trim() !== '');
    match.classList.toggle('is-active', v.match !== 'all');
    audio.classList.toggle('is-active', v.audio !== 'all');
    clear.hidden = v.query.trim() === '' && v.match === 'all' && v.audio === 'all';
    onView(v);
  }

  search.addEventListener('input', apply);
  match.addEventListener('change', apply);
  audio.addEventListener('change', apply);
  sort.addEventListener('change', () => onSort(sort.value as SortKey));
  clear.addEventListener('click', () => {
    search.value = '';
    match.value = 'all';
    audio.value = 'all';
    apply();
    search.focus();
  });

  /** Rebuild option counts from the current tracks, keeping the chosen values. */
  function refresh(): void {
    const all = tracks();
    const chosenMatch = match.value || 'all';
    const matchCounts = MATCH_STATUS_ORDER.map((s) => [s, all.filter((t) => t.matchStatus === s).length] as const).filter(([s, n]) => n > 0 || s === chosenMatch);
    match.replaceChildren(
      el('option', { value: 'all' }, `All tracks (${all.length.toLocaleString()})`),
      ...matchCounts.map(([s, n]) => el('option', { value: s }, `${MATCH_STATUS_LABELS[s as MatchStatus]} (${n.toLocaleString()})`)),
    );
    match.value = chosenMatch;

    const chosenAudio = audio.value || 'all';
    const audioCounts = AUDIO_ORDER.map((s) => [s, all.filter((t) => (t.download?.status ?? 'none') === s).length] as const).filter(([s, n]) => n > 0 || s === chosenAudio);
    audio.replaceChildren(el('option', { value: 'all' }, 'All'), ...audioCounts.map(([s, n]) => el('option', { value: s }, `${AUDIO_LABELS[s]} (${n.toLocaleString()})`)));
    audio.value = chosenAudio;
    audioField.hidden = !showAudio && !all.some((t) => t.download);
  }

  refresh();
  const element = el(
    'div',
    { class: 'toolbar', role: 'search', 'aria-label': 'Playlist' },
    field('track-search', 'Search', search),
    field('status-filter', 'Match', match),
    audioField,
    field('track-sort', 'Sort by', sort),
    clear,
    result,
  );

  return {
    element,
    refresh,
    /** Called by the table after each render. */
    showResult(shown: number, total: number, sortKey: SortKey): void {
      const text = shown === total ? `${total.toLocaleString()} tracks` : `Showing ${shown.toLocaleString()} of ${total.toLocaleString()} tracks`;
      if (result.textContent !== text) result.textContent = text;
      sort.value = sortKey;
    },
  };
}
