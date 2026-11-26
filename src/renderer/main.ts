import type { Api } from '../shared/types/api';
import { renderProject } from './screens/project';
import { renderProjects } from './screens/projects';
import { renderSettings } from './screens/settings';

declare global {
  interface Window {
    api: Api;
  }
}

const routes: Record<string, (root: HTMLElement) => Promise<void>> = {
  '#/projects': renderProjects,
  '#/settings': renderSettings,
};

const main = document.getElementById('main')!;
const titles: Record<string, string> = { '#/projects': 'Projects', '#/settings': 'Settings' };
const projectRoute = /^#\/projects\/(\d+)$/;

async function navigate(): Promise<void> {
  const projectId = projectRoute.exec(location.hash)?.[1];
  const hash = projectId ? '#/projects' : routes[location.hash] ? location.hash : '#/projects';
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.nav-link')) {
    if (link.getAttribute('href') === hash) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (projectId) return renderProject(main, Number(projectId)); // sets its own title
  document.title = `${titles[hash]} | Local Playlist Matcher`;
  await routes[hash]!(main);
}

// Files dropped outside the import area must not open in the window.
for (const type of ['dragover', 'drop']) window.addEventListener(type, (event) => event.preventDefault());

window.addEventListener('hashchange', () => {
  void navigate().then(() => main.focus());
});
void navigate();
