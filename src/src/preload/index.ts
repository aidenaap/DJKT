import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/constants/ipc-channels';
import type { Api } from '../shared/types/api';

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
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch),
  },
  dialog: {
    chooseFolder: () => ipcRenderer.invoke(IPC.dialogChooseFolder),
  },
};

contextBridge.exposeInMainWorld('api', api);
