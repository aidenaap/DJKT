import type { Track } from '../../shared/types/api';
import { createAnalysisPanel } from '../components/analysis-panel';
import { el } from '../components/dom';
import { createDownloadPanel, downloadsOffCard } from '../components/download-panel';
import { createImportPanel } from '../components/import-panel';
import { openMatchDetails } from '../components/match-details';
import { createMatchPanel } from '../components/match-panel';
import { createPlaylistToolbar } from '../components/playlist-toolbar';
import { createTrackTable, formatDuration } from '../components/track-table';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export async function renderProject(root: HTMLElement, id: number): Promise<void> {
  let project = await window.api.projects.get(id);
  const breadcrumb = el(
    'nav',
    { 'aria-label': 'Breadcrumb' },
    el(
      'ol',
      { class: 'flex gap-2 text-base text-ink-soft' },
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
  const refreshAll = () => {
    table.setTracks(tracks);
    toolbar.refresh();
    matchPanel.refresh();
    downloadPanel?.refresh();
    analysisPanel.refresh();
    updateMeta();
  };
  const replaceTrack = (next: Track) => {
    tracks = tracks.map((t) => (t.id === next.id ? next : t));
    refreshAll();
  };
  // Toolbar first: the table reports its first render to it.
  const toolbar = createPlaylistToolbar({
    tracks: () => tracks,
    showAudio: youtubeDownloads,
    onView: (view) => table.setView(view),
    onSort: (key) => table.setSort(key, key === 'score'),
  });
  const table = createTrackTable(tracks, {
    onOpen: (t) => openMatchDetails(t, { projectId: id, onChange: replaceTrack }),
    onRender: (shown, total, sortKey) => toolbar.showResult(shown, total, sortKey),
  });
  const matchPanel = createMatchPanel({ projectId: id, tracks: () => tracks, onTrack: replaceTrack, onCurrent: (trackId) => table.setCurrent(trackId) });
  const downloadPanel = youtubeDownloads
    ? createDownloadPanel({ projectId: id, tracks: () => tracks, onTrack: replaceTrack, onCurrent: (trackId) => table.setDownloading(trackId) })
    : null;
  const analysisPanel = createAnalysisPanel({ projectId: id, tracks: () => tracks, onTrack: replaceTrack });
  const processing = el('div', { class: 'grid gap-4 xl:grid-cols-2' }, matchPanel.element, downloadPanel?.element ?? downloadsOffCard(), analysisPanel.element);

  // Header facts, all read from the saved tracks and project.
  const meta = el('dl', { class: 'project-meta' });
  function updateMeta(): void {
    const items: [string, string][] = [];
    if (tracks.length > 0) {
      const known = tracks.filter((t) => t.durationMs !== null);
      const total = known.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
      const n = tracks.length.toLocaleString();
      items.push(['Tracks', n]);
      if (known.length) items.push(['Duration', `${formatDuration(total)}${known.length < tracks.length ? ' (where known)' : ''}`]);
      items.push(['Matched', `${tracks.filter((t) => t.bestCandidate).length.toLocaleString()} of ${n}`]);
      if (youtubeDownloads || tracks.some((t) => t.download)) items.push(['Downloaded', `${tracks.filter((t) => t.download?.status === 'done').length.toLocaleString()} of ${n}`]);
      if (tracks.some((t) => t.analysis)) items.push(['Analyzed', `${tracks.filter((t) => t.analysis?.status === 'done').length.toLocaleString()} of ${n}`]);
    }
    items.push(['Updated', dateFormat.format(new Date(project!.updatedAt))]);
    meta.replaceChildren(...items.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v))));
  }

  const review = el('section', { 'aria-labelledby': 'playlist-heading', class: 'flex flex-col gap-4' });
  const replace = el('details', { class: 'flex flex-col gap-4' }, el('summary', { class: 'font-condensed text-xl font-semibold' }, 'Replace playlist'));
  const panel = createImportPanel({
    projectId: id,
    currentCount: () => tracks.length,
    onImported: async (next) => {
      tracks = next;
      project = (await window.api.projects.get(id)) ?? project; // import updates the project's timestamp
      refreshAll();
      show();
    },
  });

  function show(): void {
    if (tracks.length === 0) {
      review.replaceChildren();
      body.replaceChildren(panel);
      return;
    }
    review.replaceChildren(el('h2', { id: 'playlist-heading' }, 'Playlist'), toolbar.element, el('div', { class: 'table-shell scrollbar-slim' }, table.element));
    replace.open = false;
    replace.replaceChildren(replace.firstElementChild!, panel);
    body.replaceChildren(processing, review, replace);
  }

  const body = el('div', { class: 'flex flex-col gap-10' });
  updateMeta();
  show();
  root.replaceChildren(
    el('div', { class: 'flex flex-col gap-8' }, el('header', { class: 'flex flex-col gap-4' }, breadcrumb, el('h1', {}, project.name), meta), body),
  );
}
