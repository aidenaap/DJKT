import { join } from 'node:path';
import { BrowserWindow } from 'electron';
import { rendererUrl } from '../security/harden';

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Synthetic DJ',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  });

  win.once('ready-to-show', () => win.show());
  // Screen, cue editor and audio errors also go to the terminal, so failures are visible without DevTools.
  win.webContents.on('console-message', (event) => {
    if (event.message.startsWith('[view]')) console.error(event.message);
    else if (event.message.startsWith('[cue-editor]')) console.log(event.message);
  });
  win.webContents.on('render-process-gone', (_event, details) => console.error(`[view] Renderer stopped: ${details.reason} (exit code ${details.exitCode})`));
  void win.loadURL(rendererUrl());
  return win;
}
