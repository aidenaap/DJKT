import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, session, shell } from 'electron';

/** URL of the bundled renderer, or the Vite dev server during `npm run dev`. */
export function rendererUrl(): string {
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devUrl) return devUrl;
  return pathToFileURL(join(__dirname, '../renderer/index.html')).href;
}

export function isTrustedUrl(url: string): boolean {
  const trusted = new URL(rendererUrl());
  const target = new URL(url);
  return trusted.protocol === 'file:'
    ? target.protocol === 'file:' && target.pathname === trusted.pathname
    : target.origin === trusted.origin;
}

/** Applies Electron security checklist defaults to every window and session. */
export function hardenApp(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, url) => {
      if (!isTrustedUrl(url)) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      // Only plain web links leave the app, and only in the user's browser.
      if (url.startsWith('https://')) void shell.openExternal(url);
      return { action: 'deny' };
    });
  });

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
  });
}
