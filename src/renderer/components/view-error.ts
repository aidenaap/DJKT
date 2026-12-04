import { el, errorMessage } from './dom';

/** Logs with a prefix the main process forwards to the terminal, so failures show without DevTools. */
export function logViewError(where: string, error: unknown): void {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`[view] ${where}: ${detail}`);
}

/** Replaces a screen that failed to render with the error, its details and a way back. Never fails silently. */
export function renderViewError(root: HTMLElement, where: string, error: unknown, retry: () => void): void {
  logViewError(where, error);
  document.title = 'Something went wrong | Synthetic DJ';
  const again = el('button', { type: 'button', class: 'btn btn-primary' }, 'Try again');
  again.addEventListener('click', retry);
  const stack = error instanceof Error && error.stack ? error.stack : String(error);
  root.replaceChildren(
    el(
      'section',
      { class: 'view-error', role: 'alert', 'aria-labelledby': 'view-error-heading' },
      el('h1', { id: 'view-error-heading' }, 'This screen could not load'),
      el('p', { class: 'view-error-message' }, errorMessage(error)),
      el('p', { class: 'text-sm text-ink-soft' }, 'The same details are in the terminal and in DevTools (Ctrl+Shift+I). Copy them when you report this.'),
      el('details', { class: 'view-error-details' }, el('summary', {}, 'Technical details'), el('pre', { class: 'scrollbar-slim' }, `${where}\n${stack}`)),
      el('div', { class: 'panel-actions' }, again, el('a', { href: '#/projects', class: 'btn btn-secondary' }, 'Back to Projects')),
    ),
  );
}
