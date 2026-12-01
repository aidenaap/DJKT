import type { Track } from '../../shared/types/api';
import { MATCH_STATUS_LABELS, MATCH_STATUS_ORDER } from '../../shared/constants/match-status';
import { el } from '../components/dom';
import { createDownloadPanel } from '../components/download-panel';
import { createImportPanel } from '../components/import-panel';
import { openMatchDetails } from '../components/match-details';
import { createMatchPanel } from '../components/match-panel';
import { createTrackTable, formatDuration, type StatusFilter } from '../components/track-table';

export async function renderProject(root: HTMLElement, id: number): Promise<void> {
  const project = await window.api.projects.get(id);
  const breadcrumb = el(
    'nav',
    { 'aria-label': 'Breadcrumb' },
    el(
      'ol',
      { class: 'flex gap-2 text-ink-soft' },
      el('li', {}, el('a', { href: '#/projects', class: 'text-link' }, 'Projects'), el('span', { 'aria-hidden': 'true', class: 'ml-2' }, '/')),
      el('li', { 'aria-current': 'page' }, project?.name ?? 'Not found'),
    ),
  );

  if (!project) {
    document.title = 'Project not found | Local Playlist Matcher';
    root.replaceChildren(
      el('div', { class: 'flex flex-col gap-6' }, breadcrumb, el('h1', {}, 'Project not found'), el('p', {}, 'It may have been deleted. Go back to Projects to open another one.')),
    );
    return;
  }
  document.title = `${project.name} | Local Playlist Matcher`;

  let tracks = await window.api.tracks.list(id);
  const { youtubeDownloads } = await window.api.settings.get();
  const replaceTrack = (next: Track) => {
    tracks = tracks.map((t) => (t.id === next.id ? next : t));
    table.setTracks(tracks);
    updateFilter();
    matchPanel.refresh();
    downloadPanel?.refresh();
  };
  const table = createTrackTable(tracks, { onOpen: (t) => openMatchDetails(t, { projectId: id, onChange: replaceTrack }) });
  const matchPanel = createMatchPanel({ projectId: id, tracks: () => tracks, onTrack: replaceTrack, onCurrent: (trackId) => table.setCurrent(trackId) });
  const downloadPanel = youtubeDownloads
    ? createDownloadPanel({ projectId: id, tracks: () => tracks, onTrack: replaceTrack, onCurrent: (trackId) => table.setDownloading(trackId) })
    : null;
  const downloadSection =
    downloadPanel?.element ??
    el(
      'p',
      { class: 'max-w-[68ch] text-ink-soft' },
      'To download audio for matched tracks from YouTube, turn on YouTube downloads in ',
      el('a', { href: '#/settings', class: 'text-link' }, 'Settings'),
      '.',
    );

  const filter = el('select', { id: 'status-filter', class: 'field-input bg-paper' });
  filter.addEventListener('change', () => table.setFilter(filter.value as StatusFilter));
  function updateFilter(): void {
    const chosen = filter.value || 'all';
    const options = MATCH_STATUS_ORDER.map((s) => [s, tracks.filter((t) => t.matchStatus === s).length] as const).filter(([s, n]) => n > 0 || s === chosen);
    filter.replaceChildren(
      el('option', { value: 'all' }, `All tracks (${tracks.length.toLocaleString()})`),
      ...options.map(([s, n]) => el('option', { value: s }, `${MATCH_STATUS_LABELS[s]} (${n.toLocaleString()})`)),
    );
    filter.value = chosen;
  }
  const review = el('section', { 'aria-labelledby': 'playlist-heading', class: 'flex flex-col gap-4' });
  const replace = el('details', { class: 'flex flex-col gap-4' }, el('summary', { class: 'cursor-pointer font-condensed text-xl font-semibold' }, 'Replace playlist'));
  const panel = createImportPanel({
    projectId: id,
    currentCount: () => tracks.length,
    onImported: (next) => {
      tracks = next;
      table.setTracks(tracks);
      matchPanel.refresh();
      downloadPanel?.refresh();
      show();
    },
  });

  function show(): void {
    if (tracks.length === 0) {
      review.replaceChildren();
      body.replaceChildren(panel);
      return;
    }
    const known = tracks.filter((t: Track) => t.durationMs !== null);
    const total = known.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
    const summary = `${tracks.length.toLocaleString()} tracks in playlist order` + (known.length ? `, ${formatDuration(total)} total${known.length < tracks.length ? ' (where known)' : ''}` : '');
    updateFilter();
    review.replaceChildren(
      el('h2', { id: 'playlist-heading' }, 'Playlist'),
      el('p', { class: 'text-ink-soft' }, summary),
      el('div', { class: 'flex items-center gap-3' }, el('label', { for: 'status-filter', class: 'font-condensed font-semibold' }, 'Show'), filter),
      el('div', { class: 'scrollbar-slim overflow-x-auto' }, table.element),
    );
    replace.open = false;
    replace.replaceChildren(replace.firstElementChild!, panel);
    body.replaceChildren(matchPanel.element, downloadSection, review, replace);
  }

  const body = el('div', { class: 'flex flex-col gap-10' });
  show();
  root.replaceChildren(
    el('div', { class: 'flex flex-col gap-10' }, el('header', { class: 'flex flex-col gap-4' }, breadcrumb, el('h1', {}, project.name)), body),
  );
}
