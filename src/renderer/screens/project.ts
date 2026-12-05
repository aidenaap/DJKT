import type { Track } from '../../shared/types/api';
import { createAnalysisPanel } from '../components/analysis-panel';
import { el } from '../components/dom';
import { createDownloadPanel, downloadsOffCard } from '../components/download-panel';
import { createExportPanel } from '../components/export-panel';
import { createImportPanel } from '../components/import-panel';
import { openMatchDetails } from '../components/match-details';
import { createMatchPanel } from '../components/match-panel';
import { createPlaylistToolbar } from '../components/playlist-toolbar';
import { createRunLock, lockMessage } from '../components/run-lock';
import { createSetPanel } from '../components/set-panel';
import { createStepTabs } from '../components/step-tabs';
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
    document.title = 'Project not found | Synthetic DJ';
    root.replaceChildren(
      el('div', { class: 'flex flex-col gap-6' }, breadcrumb, el('h1', {}, 'Project not found'), el('p', {}, 'It may have been deleted. Go back to Projects to open another one.')),
    );
    return;
  }
  document.title = `${project.name} | Synthetic DJ`;

  let tracks = await window.api.tracks.list(id);
  // One run at a time: while a step runs, the others and the track panel's actions are disabled.
  const lock = createRunLock();
  const runNote = el('p', { class: 'run-note', role: 'status', hidden: '' });
  lock.onChange(() => {
    const owner = lock.owner();
    runNote.hidden = owner === null;
    runNote.textContent = owner ? lockMessage(owner) : '';
    matchPanel.refresh();
    downloadPanel?.refresh();
    analysisPanel.refresh();
    importPanel.refresh();
    exportPanel.refresh();
    setPanel.refresh();
  });
  const { youtubeDownloads, audioFormat } = await window.api.settings.get();
  const refreshAll = () => {
    table.setTracks(tracks);
    toolbar.refresh();
    matchPanel.refresh();
    downloadPanel?.refresh();
    analysisPanel.refresh();
    importPanel.refresh();
    exportPanel.refresh();
    reloadSet();
    updateMeta();
    showPlaylist();
  };
  // The set re-scores against new analysis; batched, since a run changes tracks many times a second.
  let setTimer: ReturnType<typeof setTimeout> | undefined;
  const reloadSet = () => {
    clearTimeout(setTimer);
    setTimer = setTimeout(() => void setPanel.reload(), 600);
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
    onOpen: (t) => openMatchDetails(t, { projectId: id, onChange: replaceTrack, lock }),
    onRender: (shown, total, sortKey) => toolbar.showResult(shown, total, sortKey),
  });
  const matchPanel = createMatchPanel({ projectId: id, tracks: () => tracks, onTrack: replaceTrack, onCurrent: (trackId) => table.setCurrent(trackId), lock });
  const downloadPanel = youtubeDownloads
    ? createDownloadPanel({ projectId: id, tracks: () => tracks, onTrack: replaceTrack, onCurrent: (trackId) => table.setDownloading(trackId), audioFormat, lock })
    : null;
  const analysisPanel = createAnalysisPanel({ projectId: id, tracks: () => tracks, onTrack: replaceTrack, lock });
  const exportPanel = createExportPanel({ projectId: id, tracks: () => tracks, lock });
  const setPanel = createSetPanel({ projectId: id, lock });
  const importPanel = createImportPanel({
    projectId: id,
    currentCount: () => tracks.length,
    lock,
    onImported: async (next) => {
      tracks = next;
      project = (await window.api.projects.get(id)) ?? project; // import updates the project's timestamp
      refreshAll();
      steps.select(1);
    },
  });
  const steps = createStepTabs(
    [
      { label: 'Import Playlist', panel: importPanel.element },
      { label: 'Clean Titles', panel: matchPanel.element },
      { label: 'Audio Downloads', panel: downloadPanel?.element ?? downloadsOffCard() },
      { label: 'BPM, Key, & Hot Cues', panel: analysisPanel.element },
      { label: 'Export', panel: exportPanel.element },
      { label: 'DJ Set', panel: setPanel.element },
    ],
    tracks.length === 0 ? 0 : 1,
  );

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

  // The playlist section always shows: the table once tracks exist, an empty state before.
  const playlist = el('div', { class: 'flex flex-col gap-4' });
  const tableShell = el('div', { class: 'table-shell scrollbar-slim' }, table.element);
  const toImport = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Go to Import Playlist');
  toImport.addEventListener('click', () => steps.select(0, true));
  const empty = el('div', { class: 'empty-state' }, el('p', {}, 'No playlist yet. Import a file in step 01 and its tracks appear here.'), toImport);
  function showPlaylist(): void {
    playlist.replaceChildren(...(tracks.length ? [toolbar.element, tableShell] : [empty]));
  }

  const review = el('section', { 'aria-labelledby': 'playlist-heading', class: 'flex flex-col gap-4' }, el('h2', { id: 'playlist-heading' }, 'Playlist'), playlist);
  const body = el('div', { class: 'flex flex-col gap-10' }, el('div', { class: 'flex flex-col gap-4' }, steps.element, runNote), review);
  updateMeta();
  showPlaylist();
  root.replaceChildren(
    el('div', { class: 'flex flex-col gap-8' }, el('header', { class: 'flex flex-col gap-4' }, breadcrumb, el('h1', {}, project.name), meta), body),
  );
}
