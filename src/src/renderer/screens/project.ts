import type { Track } from '../../shared/types/api';
import { el } from '../components/dom';
import { createImportPanel } from '../components/import-panel';
import { createTrackTable, formatDuration } from '../components/track-table';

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
  const review = el('section', { 'aria-labelledby': 'playlist-heading', class: 'flex flex-col gap-4' });
  const replace = el('details', { class: 'flex flex-col gap-4' }, el('summary', { class: 'cursor-pointer font-condensed text-xl font-semibold' }, 'Replace playlist'));
  const panel = createImportPanel({
    projectId: id,
    currentCount: () => tracks.length,
    onImported: (next) => {
      tracks = next;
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
    review.replaceChildren(
      el('h2', { id: 'playlist-heading' }, 'Playlist'),
      el('p', { class: 'text-ink-soft' }, summary),
      el('div', { class: 'scrollbar-slim overflow-x-auto' }, createTrackTable(tracks)),
    );
    replace.open = false;
    replace.replaceChildren(replace.firstElementChild!, panel);
    body.replaceChildren(review, replace);
  }

  const body = el('div', { class: 'flex flex-col gap-10' });
  show();
  root.replaceChildren(
    el('div', { class: 'flex flex-col gap-10' }, el('header', { class: 'flex flex-col gap-4' }, breadcrumb, el('h1', {}, project.name)), body),
  );
}
