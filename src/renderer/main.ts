import type { Api } from '../shared/types/api';
import { initProjectNav, refreshProjectNav, setCurrentNav } from './components/project-nav';
import { logViewError, renderViewError } from './components/view-error';
import { renderProject } from './screens/project';
import { renderProjects } from './screens/projects';
import { renderSettings } from './screens/settings';
import { renderTutorial } from './screens/tutorial';

declare global {
  interface Window {
    api: Api;
  }
}

const routes: Record<string, (root: HTMLElement) => Promise<void>> = {
  '#/projects': renderProjects,
  '#/tutorial': renderTutorial,
  '#/settings': renderSettings,
};

const main = document.getElementById('main')!;
const titles: Record<string, string> = { '#/projects': 'Projects', '#/tutorial': 'Tutorial', '#/settings': 'Settings' };
const projectRoute = /^#\/projects\/(\d+)$/;

async function navigate(): Promise<void> {
  const projectId = projectRoute.exec(location.hash)?.[1];
  const hash = projectId ? '#/projects' : routes[location.hash] ? location.hash : '#/projects';
  setCurrentNav(projectId ? location.hash : hash);
  try {
    if (projectId) return await renderProject(main, Number(projectId)); // sets its own title
    document.title = `${titles[hash]} | Synthetic DJ`;
    await routes[hash]!(main);
  } catch (error) {
    // A screen that throws shows the error in place of the old screen, and logs it to the terminal.
    renderViewError(main, `Opening ${location.hash || '#/projects'}`, error, () => void navigate());
  }
}

// Errors outside a screen's first render (clicks, progress events) are logged too.
window.addEventListener('error', (event) => logViewError('Uncaught error', event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => logViewError('Unhandled promise rejection', event.reason));

// Files dropped outside the import area must not open in the window.
for (const type of ['dragover', 'drop']) window.addEventListener(type, (event) => event.preventDefault());

window.addEventListener('hashchange', () => {
  void navigate().then(() => main.focus());
});
initProjectNav();
void refreshProjectNav();
void navigate();
