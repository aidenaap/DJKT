import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/constants/ipc-channels';
import type { AnalysisProgress, Api, DownloadProgress, MatchProgress } from '../shared/types/api';

// Narrow, typed bridge. The renderer never receives ipcRenderer itself.
const api: Api = {
  projects: {
    list: () => ipcRenderer.invoke(IPC.projectsList),
    get: (id) => ipcRenderer.invoke(IPC.projectsGet, id),
    create: (name) => ipcRenderer.invoke(IPC.projectsCreate, name),
    delete: (id) => ipcRenderer.invoke(IPC.projectsDelete, id),
  },
  tracks: {
    list: (projectId) => ipcRenderer.invoke(IPC.tracksList, projectId),
  },
  imports: {
    preview: (file) => ipcRenderer.invoke(IPC.importPreview, file),
    commit: (request) => ipcRenderer.invoke(IPC.importCommit, request),
  },
  matching: {
    start: (request) => ipcRenderer.invoke(IPC.matchStart, request),
    cancel: (projectId) => ipcRenderer.invoke(IPC.matchCancel, projectId),
    current: (projectId) => ipcRenderer.invoke(IPC.matchCurrent, projectId),
    candidates: (trackId) => ipcRenderer.invoke(IPC.matchCandidates, trackId),
    select: (request) => ipcRenderer.invoke(IPC.matchSelect, request),
    markUnavailable: (trackId) => ipcRenderer.invoke(IPC.matchMarkUnavailable, trackId),
    reset: (trackId) => ipcRenderer.invoke(IPC.matchReset, trackId),
    onProgress: (listener) => {
      // Pass only the payload; the renderer never sees the IPC event object.
      const wrapped = (_event: Electron.IpcRendererEvent, progress: MatchProgress) => listener(progress);
      ipcRenderer.on(IPC.matchProgress, wrapped);
      return () => ipcRenderer.removeListener(IPC.matchProgress, wrapped);
    },
  },
  downloads: {
    start: (request) => ipcRenderer.invoke(IPC.downloadStart, request),
    cancel: (projectId) => ipcRenderer.invoke(IPC.downloadCancel, projectId),
    current: (projectId) => ipcRenderer.invoke(IPC.downloadCurrent, projectId),
    reveal: (trackId) => ipcRenderer.invoke(IPC.downloadReveal, trackId),
    checkTools: () => ipcRenderer.invoke(IPC.toolsCheck),
    onProgress: (listener) => {
      const wrapped = (_event: Electron.IpcRendererEvent, progress: DownloadProgress) => listener(progress);
      ipcRenderer.on(IPC.downloadProgress, wrapped);
      return () => ipcRenderer.removeListener(IPC.downloadProgress, wrapped);
    },
  },
  analysis: {
    start: (projectId) => ipcRenderer.invoke(IPC.analysisStart, projectId),
    cancel: (projectId) => ipcRenderer.invoke(IPC.analysisCancel, projectId),
    current: (projectId) => ipcRenderer.invoke(IPC.analysisCurrent, projectId),
    edit: (request) => ipcRenderer.invoke(IPC.analysisEdit, request),
    onProgress: (listener) => {
      const wrapped = (_event: Electron.IpcRendererEvent, progress: AnalysisProgress) => listener(progress);
      ipcRenderer.on(IPC.analysisProgress, wrapped);
      return () => ipcRenderer.removeListener(IPC.analysisProgress, wrapped);
    },
  },
  cues: {
    save: (request) => ipcRenderer.invoke(IPC.cuesSave, request),
    reset: (trackId) => ipcRenderer.invoke(IPC.cuesReset, trackId),
    audio: (trackId) => ipcRenderer.invoke(IPC.cuesAudio, trackId),
  },
  exports: {
    start: (request) => ipcRenderer.invoke(IPC.exportStart, request),
    reveal: (projectId) => ipcRenderer.invoke(IPC.exportReveal, projectId),
  },
  sets: {
    get: (projectId) => ipcRenderer.invoke(IPC.setsGet, projectId),
    generate: (edit) => ipcRenderer.invoke(IPC.setsGenerate, edit),
    save: (edit) => ipcRenderer.invoke(IPC.setsSave, edit),
    export: (request) => ipcRenderer.invoke(IPC.setsExport, request),
    reveal: (projectId) => ipcRenderer.invoke(IPC.setsReveal, projectId),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch),
  },
  dialog: {
    chooseFolder: (purpose) => ipcRenderer.invoke(IPC.dialogChooseFolder, purpose),
  },
};

contextBridge.exposeInMainWorld('api', api);
