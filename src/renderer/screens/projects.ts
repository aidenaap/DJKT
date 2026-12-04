import type { Project } from '../../shared/types/api';
import { el, errorMessage } from '../components/dom';
import { refreshProjectNav } from '../components/project-nav';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export async function renderProjects(root: HTMLElement): Promise<void> {
  const input = el('input', {
    id: 'project-name',
    name: 'name',
    class: 'field-input w-80',
    maxlength: '120',
    autocomplete: 'off',
    'aria-describedby': 'project-name-error',
  });
  const error = el('p', { id: 'project-name-error', class: 'field-error' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-ink-soft' });
  const listRegion = el('section', { 'aria-labelledby': 'projects-heading', class: 'flex flex-col gap-4' });

  const form = el(
    'form',
    { class: 'flex flex-col gap-2', novalidate: '' },
    el('label', { for: 'project-name', class: 'font-condensed font-semibold' }, 'Project name'),
    el('div', { class: 'flex items-center gap-4' }, input, el('button', { type: 'submit', class: 'btn btn-primary' }, 'Create project')),
    error,
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const project = await window.api.projects.create(input.value);
      input.value = '';
      input.removeAttribute('aria-invalid');
      error.textContent = '';
      status.textContent = `Created “${project.name}”.`;
      await refresh();
      void refreshProjectNav();
    } catch (e) {
      input.setAttribute('aria-invalid', 'true');
      error.textContent = errorMessage(e);
      input.focus();
    }
  });

  async function remove(project: Project): Promise<void> {
    if (!confirm(`Delete “${project.name}”? This removes it from this PC and cannot be undone.`)) return;
    try {
      await window.api.projects.delete(project.id);
      status.textContent = `Deleted “${project.name}”.`;
    } catch (e) {
      status.textContent = `Could not delete the project: ${errorMessage(e)}`;
    }
    await refresh();
    void refreshProjectNav();
  }

  async function refresh(): Promise<void> {
    const projects = await window.api.projects.list();
    const heading = el('h2', { id: 'projects-heading' }, 'Recent projects');
    if (projects.length === 0) {
      listRegion.replaceChildren(heading, el('p', { class: 'text-ink-soft' }, 'No projects yet. Create one above to get started.'));
      return;
    }
    const rows = projects.map((p) => {
      const del = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': `Delete ${p.name}` }, 'Delete');
      del.addEventListener('click', () => void remove(p));
      return el(
        'tr',
        {},
        el('th', { scope: 'row', class: 'font-semibold' }, el('a', { href: `#/projects/${p.id}`, class: 'text-link' }, p.name)),
        el('td', { class: 'tabular-nums text-ink-soft' }, dateFormat.format(new Date(p.createdAt))),
        el('td', { class: 'tabular-nums text-ink-soft' }, dateFormat.format(new Date(p.updatedAt))),
        el('td', { class: 'num' }, del),
      );
    });
    listRegion.replaceChildren(
      heading,
      el(
        'div',
        { class: 'table-shell max-w-4xl' },
        el(
          'table',
          { class: 'data-table' },
          el('caption', { class: 'sr-only' }, 'Saved projects, most recently updated first'),
          el(
            'thead',
            {},
            el(
              'tr',
              {},
              el('th', { scope: 'col' }, 'Name'),
              el('th', { scope: 'col' }, 'Created'),
              el('th', { scope: 'col' }, 'Updated'),
              el('th', { scope: 'col' }, el('span', { class: 'sr-only' }, 'Actions')),
            ),
          ),
          el('tbody', {}, ...rows),
        ),
      ),
    );
  }

  root.replaceChildren(
    el(
      'div',
      { class: 'flex flex-col gap-10' },
      el(
        'header',
        { class: 'flex flex-col gap-4' },
        el('h1', {}, 'Projects'),
        el(
          'p',
          { class: 'max-w-[60ch] text-ink-soft' },
          'Each project holds one playlist and its matching history, stored only on this PC. Open a project to import a CSV or JSON playlist export. Audio is downloaded from YouTube only if you turn that on in Settings.',
        ),
      ),
      form,
      status,
      listRegion,
    ),
  );
  await refresh();
}
