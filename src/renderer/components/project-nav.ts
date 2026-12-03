import { el } from './dom';

let current = '#/projects';

/** Wires the sidebar's Projects toggle. The drawer's slide and fade are CSS, keyed off aria-expanded. */
export function initProjectNav(): void {
  const toggle = document.getElementById('projects-toggle')!;
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  });
}

/** Rebuilds the drawer's links: All projects, then each project, most recently updated first. */
export async function refreshProjectNav(): Promise<void> {
  const projects = await window.api.projects.list();
  document.getElementById('project-list')!.replaceChildren(
    el('li', {}, el('a', { class: 'nav-sublink', href: '#/projects' }, 'All projects')),
    ...projects.map((p) => el('li', {}, el('a', { class: 'nav-sublink', href: `#/projects/${p.id}`, title: p.name }, p.name))),
  );
  setCurrentNav(current);
}

/** Marks the link for the current route. The Projects toggle stays lit on the projects list and every project. */
export function setCurrentNav(hash: string): void {
  current = hash;
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.nav-link[href], .nav-sublink')) {
    if (link.getAttribute('href') === hash) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.getElementById('projects-toggle')!.toggleAttribute('data-active', hash.startsWith('#/projects'));
}
