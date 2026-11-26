import type { ColumnMapping, ImportCommit, ImportFile, Settings, SettingsPatch } from '../validation/schemas';

export interface Project {
  id: number;
  name: string;
  sourceType: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Track {
  id: number;
  position: number;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  isrc: string | null;
}

export type SourceType = 'spotify-account-export' | 'csv' | 'json';

export type ImportPreview =
  | {
      status: 'ready';
      sourceType: SourceType;
      playlists: { name: string; trackCount: number; skipped: number }[];
    }
  /** Unrecognized CSV: the user maps columns, then commits with that mapping. */
  | { status: 'needs-mapping'; headers: string[]; sampleRows: string[][] };

export type { ColumnMapping, ImportCommit, ImportFile };

/** The only surface the renderer can reach. Exposed by the preload as `window.api`. */
export interface Api {
  projects: {
    list(): Promise<Project[]>;
    get(id: number): Promise<Project | null>;
    create(name: string): Promise<Project>;
    delete(id: number): Promise<void>;
  };
  tracks: {
    list(projectId: number): Promise<Track[]>;
  };
  imports: {
    preview(file: ImportFile): Promise<ImportPreview>;
    commit(request: ImportCommit): Promise<Track[]>;
  };
  settings: {
    get(): Promise<Settings>;
    update(patch: SettingsPatch): Promise<Settings>;
  };
  dialog: {
    chooseFolder(): Promise<string | null>;
  };
}
