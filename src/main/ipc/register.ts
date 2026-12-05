import { existsSync } from 'node:fs';
import { BrowserWindow, dialog, ipcMain, nativeTheme, shell, type IpcMainInvokeEvent, type OpenDialogOptions } from 'electron';
import { z } from 'zod';
import { IPC } from '../../shared/constants/ipc-channels';
import {
  analysisEditSchema,
  cuesSaveSchema,
  downloadStartSchema,
  exportStartSchema,
  folderPurposeSchema,
  importCommitSchema,
  importFileSchema,
  matchStartSchema,
  projectIdSchema,
  projectNameSchema,
  selectCandidateSchema,
  setEditSchema,
  setExportSchema,
  setSettingsSchema,
  settingsPatchSchema,
  trackIdSchema,
} from '../../shared/validation/schemas';
import { MIN_SET_TRACKS } from '../../shared/constants/limits';
import type { Track } from '../../shared/types/api';
import { parsePlaylistFile, previewPlaylistFile } from '../../core/playlist/import-file';
import { ImportError } from '../../core/playlist/types';
import type { createAnalysisRunner } from '../../core/analysis/analysis-runner';
import type { createCuesRepository } from '../../core/storage/repositories/cues';
import type { createDjSetsRepository } from '../../core/storage/repositories/dj-sets';
import { buildSequence } from '../../core/set-creator/sequence';
import { buildSetView, toSetTrack } from '../../core/set-creator/set-view';
import type { createDownloadRunner } from '../../core/downloads/download-runner';
import { checkTools, safeFileName, toolPaths } from '../../core/downloads/yt-dlp';
import { ensurePlainM4a } from '../../core/audio/m4a-container';
import { readTrackAudio } from '../../core/audio/read-track-audio';
import { withDownbeat } from '../../core/cues/user-cues';
import { exportProject } from '../../core/export/export-project';
import type { ExportTrack } from '../../core/export/types';
import type { createMatchRunner } from '../../core/matching/match-runner';
import type { createDownloadsRepository } from '../../core/storage/repositories/downloads';
import type { createMatchesRepository } from '../../core/storage/repositories/matches';
import type { createProjectsRepository } from '../../core/storage/repositories/projects';
import type { createSettingsRepository } from '../../core/storage/repositories/settings';
import type { createTracksRepository } from '../../core/storage/repositories/tracks';
import { isTrustedUrl } from '../security/harden';

interface Deps {
  projects: ReturnType<typeof createProjectsRepository>;
  settings: ReturnType<typeof createSettingsRepository>;
  tracks: ReturnType<typeof createTracksRepository>;
  matches: ReturnType<typeof createMatchesRepository>;
  runner: ReturnType<typeof createMatchRunner>;
  downloads: ReturnType<typeof createDownloadsRepository>;
  downloadRunner: ReturnType<typeof createDownloadRunner>;
  analysisRunner: ReturnType<typeof createAnalysisRunner>;
  /** The project's folder in the base library folder. Throws with a readable message when none is set. */
  projectFolder: (projectId: number) => string;
  cues: ReturnType<typeof createCuesRepository>;
  djSets: ReturnType<typeof createDjSetsRepository>;
}

/** Registers a handler that rejects untrusted senders and invalid input before running. */
function handle<S extends z.ZodType, R>(
  channel: string,
  schema: S,
  fn: (input: z.infer<S>, event: IpcMainInvokeEvent) => R,
): void {
  ipcMain.handle(channel, async (event, raw: unknown) => {
    if (!event.senderFrame || !isTrustedUrl(event.senderFrame.url)) throw new Error('Untrusted IPC sender.');
    try {
      return await fn(schema.parse(raw), event);
    } catch (error) {
      // Send the renderer a readable message instead of a serialized issue list.
      if (error instanceof z.ZodError) throw new Error(error.issues[0]?.message ?? 'Invalid input.');
      console.error(`[ipc] ${channel}:`, error); // the renderer only gets the message; the stack stays here
      throw error;
    }
  });
}

export function registerIpcHandlers({ projects, settings, tracks, matches, runner, downloads, downloadRunner, analysisRunner, projectFolder, cues, djSets }: Deps): void {
  const none = z.undefined(); // channels that take no input

  handle(IPC.projectsList, none, () => projects.list());
  handle(IPC.projectsGet, projectIdSchema, (id) => projects.get(id));
  handle(IPC.projectsCreate, projectNameSchema, (name) => projects.create(name));
  handle(IPC.projectsDelete, projectIdSchema, (id) => projects.delete(id));

  handle(IPC.tracksList, projectIdSchema, (projectId) => tracks.listByProject(projectId));
  handle(IPC.importPreview, importFileSchema, (file) => previewPlaylistFile(file));
  handle(IPC.importCommit, importCommitSchema, ({ projectId, file, playlistIndex, mapping }) => {
    const { sourceType, playlists } = parsePlaylistFile(file, mapping);
    const playlist = playlists[playlistIndex];
    if (!playlist) throw new ImportError('That playlist is no longer in the file. Choose the file again.');
    return tracks.replaceForProject(projectId, sourceType, playlist.tracks);
  });

  handle(IPC.matchStart, matchStartSchema, (request) => runner.start(request));
  handle(IPC.matchCancel, projectIdSchema, (projectId) => runner.cancel(projectId));
  handle(IPC.matchCurrent, projectIdSchema, (projectId) => runner.current(projectId));
  handle(IPC.matchCandidates, trackIdSchema, (trackId) => matches.listCandidates(trackId));
  handle(IPC.matchSelect, selectCandidateSchema, ({ trackId, candidateId }) => matches.select(trackId, candidateId));
  handle(IPC.matchMarkUnavailable, trackIdSchema, (trackId) => matches.markUnavailable(trackId));
  handle(IPC.matchReset, trackIdSchema, (trackId) => matches.reset(trackId));

  handle(IPC.downloadStart, downloadStartSchema, (request) => {
    if (!settings.get().youtubeDownloads) throw new Error('YouTube downloads are turned off. Turn them on in Settings.');
    return downloadRunner.start(request);
  });
  handle(IPC.downloadCancel, projectIdSchema, (projectId) => downloadRunner.cancel(projectId));
  handle(IPC.downloadCurrent, projectIdSchema, (projectId) => downloadRunner.current(projectId));
  handle(IPC.downloadReveal, trackIdSchema, (trackId) => {
    // Only paths the app saved itself are revealed; the renderer never passes a path.
    const file = downloads.filePath(trackId);
    if (!file || !existsSync(file)) throw new Error('The file has been moved or deleted.');
    shell.showItemInFolder(file);
  });
  handle(IPC.analysisStart, projectIdSchema, (projectId) => analysisRunner.start(projectId));
  handle(IPC.analysisCancel, projectIdSchema, (projectId) => analysisRunner.cancel(projectId));
  handle(IPC.analysisCurrent, projectIdSchema, (projectId) => analysisRunner.current(projectId));
  handle(IPC.analysisEdit, analysisEditSchema, (request) => analysisRunner.edit(request));
  handle(IPC.cuesSave, cuesSaveSchema, ({ trackId, points, downbeatSec }) => cues.save(trackId, points, downbeatSec));
  handle(IPC.cuesReset, trackIdSchema, (trackId) => cues.clear(trackId));
  handle(IPC.cuesAudio, trackIdSchema, (trackId) => readTrackAudio(trackId, downloads.filePath(trackId)));

  // Only files the app downloaded and that are still on disk; the renderer never passes a path.
  const onDisk = (t: Track) => t.download?.status === 'done' && !!t.download.filePath && existsSync(t.download.filePath);
  const toExportTrack = (t: Track): ExportTrack => ({
    title: t.title,
    artist: t.artist,
    album: t.album,
    durationMs: t.durationMs,
    filePath: t.download!.filePath!,
    analysis: withDownbeat(t.analysis?.result ?? null, t.userDownbeatSec),
    // The user's cues win over detected ones.
    cues: t.userCues ?? t.analysis?.result?.cues?.points ?? [],
  });

  const repairM4a = (filePath: string) => ensurePlainM4a(filePath, toolPaths(settings.get().toolsFolder).ffmpeg);

  // Last export per project, so Show in folder reveals what was just written.
  const lastExport = new Map<number, string>();
  handle(IPC.exportStart, exportStartSchema, async ({ projectId, target, zip, targetFolder }) => {
    const project = projects.get(projectId);
    if (!project) throw new Error('This project no longer exists.');
    const ready = tracks.listByProject(projectId).filter(onDisk).map(toExportTrack);
    const result = await exportProject({ name: project.name, folder: projectFolder(projectId), fileStem: safeFileName(project.name) || 'Playlist', tracks: ready, target, zip, targetFolder, repairM4a });
    lastExport.set(projectId, result.zipPath ?? result.libraryPath ?? result.m3uPath);
    return result;
  });
  handle(IPC.exportReveal, projectIdSchema, (projectId) => {
    const file = lastExport.get(projectId);
    if (!file || !existsSync(file)) throw new Error('Export the project first.');
    shell.showItemInFolder(file);
  });
  // Step 06: the DJ set. Built in the main process from the stored analysis; the renderer sends only ids and settings.
  const setDefaults = setSettingsSchema.parse({});
  const setView = (projectId: number) => buildSetView(djSets.get(projectId), setDefaults, tracks.listByProject(projectId));
  const existingProject = (projectId: number) => {
    if (!projects.get(projectId)) throw new Error('This project no longer exists.');
  };
  handle(IPC.setsGet, projectIdSchema, (projectId) => {
    existingProject(projectId);
    return setView(projectId);
  });
  handle(IPC.setsSave, setEditSchema, ({ projectId, settings: setSettings, entries, removed }) => {
    existingProject(projectId);
    djSets.save(projectId, { settings: setSettings, entries, removed });
    return setView(projectId);
  });
  handle(IPC.setsGenerate, setEditSchema, ({ projectId, settings: setSettings, entries, removed }) => {
    existingProject(projectId);
    const gone = new Set(removed);
    const pool = tracks
      .listByProject(projectId)
      .map(toSetTrack)
      .filter((t): t is NonNullable<typeof t> => t !== null && !gone.has(t.id));
    if (pool.length < MIN_SET_TRACKS) throw new Error(`A set needs at least ${MIN_SET_TRACKS} downloaded, analyzed tracks; ${pool.length} are available.`);
    // Locked tracks keep their place; the chosen first track takes position 1 and a lock already there moves down one.
    const locks = new Map<number, number>();
    entries.forEach((e, i) => e.locked && locks.set(i, e.trackId));
    const opener = setSettings.openerTrackId;
    if (opener !== null && pool.some((t) => t.id === opener)) {
      for (const [pos, id] of locks) if (id === opener) locks.delete(pos);
      let carry: number | undefined = opener;
      for (let pos = 0; carry !== undefined; pos++) {
        const here = locks.get(pos);
        locks.set(pos, carry);
        carry = here;
      }
    }
    const lockedIds = new Set(locks.values());
    const sequence = buildSequence({ pool, settings: setSettings, locks });
    djSets.save(projectId, { settings: setSettings, entries: sequence.map((t) => ({ trackId: t.id, locked: lockedIds.has(t.id) })), removed });
    return setView(projectId);
  });
  const lastSetExport = new Map<number, string>();
  handle(IPC.setsExport, setExportSchema, async ({ projectId, target }) => {
    const project = projects.get(projectId);
    if (!project) throw new Error('This project no longer exists.');
    const byId = new Map(tracks.listByProject(projectId).map((t) => [t.id, t]));
    const ordered = (djSets.get(projectId)?.entries ?? []).map((e) => byId.get(e.trackId)).filter((t): t is Track => !!t && onDisk(t));
    if (ordered.length === 0) throw new Error('Generate a set first.');
    const name = `${project.name} - DJ Set`;
    const result = await exportProject({ name, folder: projectFolder(projectId), fileStem: safeFileName(name) || 'DJ Set', tracks: ordered.map(toExportTrack), target, zip: false, repairM4a });
    lastSetExport.set(projectId, result.libraryPath ?? result.m3uPath);
    return result;
  });
  handle(IPC.setsReveal, projectIdSchema, (projectId) => {
    const file = lastSetExport.get(projectId);
    if (!file || !existsSync(file)) throw new Error('Export the set first.');
    shell.showItemInFolder(file);
  });

  handle(IPC.toolsCheck, none, () => checkTools(toolPaths(settings.get().toolsFolder)));

  handle(IPC.settingsGet, none, () => settings.get());
  handle(IPC.settingsUpdate, settingsPatchSchema, (patch) => {
    const next = settings.update(patch);
    nativeTheme.themeSource = next.theme;
    return next;
  });

  handle(IPC.dialogChooseFolder, folderPurposeSchema, async (purpose, event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const title = purpose === 'tools' ? 'Choose the folder with yt-dlp and ffmpeg' : 'Choose base library folder';
    const options: OpenDialogOptions = { title, properties: ['openDirectory', 'createDirectory'] };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
}
