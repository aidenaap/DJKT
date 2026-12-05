import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme } from 'electron';
import { createAnalysisRunner } from '../core/analysis/analysis-runner';
import { createAnalyzer, type AnalyzerCommand } from '../core/analysis/analyzer';
import { writeTags } from '../core/analysis/tags';
import { createDownloadRunner } from '../core/downloads/download-runner';
import { downloadAudio, safeFileName, toolPaths } from '../core/downloads/yt-dlp';
import { createMatchRunner } from '../core/matching/match-runner';
import { createMusicBrainzProvider } from '../core/providers/search/musicbrainz';
import { createYouTubeProvider } from '../core/providers/search/youtube';
import { openDatabase } from '../core/storage/database';
import { createAnalysisRepository } from '../core/storage/repositories/analysis';
import { createCuesRepository } from '../core/storage/repositories/cues';
import { createDjSetsRepository } from '../core/storage/repositories/dj-sets';
import { createDownloadsRepository } from '../core/storage/repositories/downloads';
import { createMatchesRepository } from '../core/storage/repositories/matches';
import { createProjectsRepository } from '../core/storage/repositories/projects';
import { createSettingsRepository } from '../core/storage/repositories/settings';
import { createTracksRepository } from '../core/storage/repositories/tracks';
import { IPC } from '../shared/constants/ipc-channels';
import { registerIpcHandlers } from './ipc/register';
import { hardenApp } from './security/harden';
import { createMainWindow } from './windows/main-window';

// Renamed from Local Playlist Matcher: keep using the old data folder while it holds a library, so projects and settings stay.
// Checks the database, not the folder: Electron creates the new folder (Crashpad) before this runs.
const legacyData = join(app.getPath('appData'), 'Local Playlist Matcher');
if (existsSync(join(legacyData, 'library.db'))) app.setPath('userData', legacyData);

if (!app.requestSingleInstanceLock()) app.quit();

/**
 * Packaged: the PyInstaller build in resources/analyzer. Development: analyzer/main.py, run by analyzer/.venv if it exists,
 * else the active conda env's Python (so the Microsoft Store `python` alias cannot shadow it), else `python` on PATH.
 */
function analyzerCommand(): AnalyzerCommand {
  if (app.isPackaged) {
    return { bin: join(process.resourcesPath, 'analyzer', 'audio-analyzer.exe'), args: [], setupHint: 'Reinstall the app.' };
  }
  const root = app.getAppPath();
  const win = process.platform === 'win32';
  const candidates = [join(root, 'analyzer', '.venv', win ? 'Scripts/python.exe' : 'bin/python')];
  if (process.env['CONDA_PREFIX']) candidates.push(join(process.env['CONDA_PREFIX'], win ? 'python.exe' : 'bin/python'));
  const bin = candidates.find((c) => existsSync(c)) ?? 'python';
  return {
    bin,
    args: [join(root, 'analyzer', 'main.py')],
    setupHint: `Using ${bin}. Activate the Python environment with the analyzer packages before "npm run dev" (or create analyzer/.venv), then run "pip install -r analyzer/requirements.txt".`,
  };
}

hardenApp();

app.whenReady().then(() => {
  const db = openDatabase(join(app.getPath('userData'), 'library.db'));
  const settings = createSettingsRepository(db);
  nativeTheme.themeSource = settings.get().theme;

  const tracks = createTracksRepository(db);
  const matches = createMatchesRepository(db, tracks);
  const thresholds = () => {
    const s = settings.get();
    return { high: s.highConfidenceThreshold, review: s.reviewThreshold };
  };
  const runner = createMatchRunner({
    matches,
    // Generic app identity only, per MusicBrainz rules. Add a public product URL here before distribution.
    provider: createMusicBrainzProvider({
      userAgent: `SyntheticDJ/${app.getVersion()}`,
      timeoutMs: () => settings.get().searchTimeoutSeconds * 1000,
    }),
    thresholds,
    onProgress: (progress) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.matchProgress, progress);
    },
  });

  const projects = createProjectsRepository(db);
  const downloads = createDownloadsRepository(db, tracks);
  const tools = () => toolPaths(settings.get().toolsFolder);
  const projectFolder = (projectId: number) => {
    const library = settings.get().libraryFolder;
    if (!library) throw new Error('Choose a base library folder in Settings first.');
    return join(library, safeFileName(projects.get(projectId)?.name ?? 'Playlist'));
  };
  const downloadRunner = createDownloadRunner({
    downloads,
    provider: createYouTubeProvider(tools),
    thresholds,
    outputFolder: projectFolder,
    download: (videoId, folder, fileStem, signal) => downloadAudio(tools(), settings.get().audioFormat, videoId, folder, fileStem, signal),
    onProgress: (progress) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.downloadProgress, progress);
    },
  });

  const analyzer = createAnalyzer(analyzerCommand);
  const analysisRunner = createAnalysisRunner({
    analysis: createAnalysisRepository(db, tracks),
    analyzer: { ready: analyzer.ready, analyze: (filePath, bpmRange) => analyzer.analyze(filePath, tools().ffmpeg, bpmRange) },
    bpmRange: () => settings.get().bpmRange,
    writeTags,
    onProgress: (progress) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.analysisProgress, progress);
    },
  });

  const cues = createCuesRepository(db, tracks);
  registerIpcHandlers({ projects, settings, tracks, matches, runner, downloads, downloadRunner, analysisRunner, projectFolder, cues, djSets: createDjSetsRepository(db) });
  let mainWindow = createMainWindow();

  app.on('second-instance', () => {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow();
  });
  app.on('will-quit', () => {
    analysisRunner.quit();
    analyzer.stop();
    db.close();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
