import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme } from 'electron';
import { createMatchRunner } from '../core/matching/match-runner';
import { createMusicBrainzProvider } from '../core/providers/search/musicbrainz';
import { openDatabase } from '../core/storage/database';
import { createMatchesRepository } from '../core/storage/repositories/matches';
import { createProjectsRepository } from '../core/storage/repositories/projects';
import { createSettingsRepository } from '../core/storage/repositories/settings';
import { createTracksRepository } from '../core/storage/repositories/tracks';
import { IPC } from '../shared/constants/ipc-channels';
import { registerIpcHandlers } from './ipc/register';
import { hardenApp } from './security/harden';
import { createMainWindow } from './windows/main-window';

if (!app.requestSingleInstanceLock()) app.quit();

hardenApp();

app.whenReady().then(() => {
  const db = openDatabase(join(app.getPath('userData'), 'library.db'));
  const settings = createSettingsRepository(db);
  nativeTheme.themeSource = settings.get().theme;

  const tracks = createTracksRepository(db);
  const matches = createMatchesRepository(db, tracks);
  const runner = createMatchRunner({
    matches,
    // Generic app identity only, per MusicBrainz rules. Add a public product URL here before distribution.
    provider: createMusicBrainzProvider({
      userAgent: `LocalPlaylistMatcher/${app.getVersion()}`,
      timeoutMs: () => settings.get().searchTimeoutSeconds * 1000,
    }),
    thresholds: () => {
      const s = settings.get();
      return { high: s.highConfidenceThreshold, review: s.reviewThreshold };
    },
    onProgress: (progress) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.matchProgress, progress);
    },
  });

  registerIpcHandlers({ projects: createProjectsRepository(db), settings, tracks, matches, runner });
  let mainWindow = createMainWindow();

  app.on('second-instance', () => {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow();
  });
  app.on('will-quit', () => db.close());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
