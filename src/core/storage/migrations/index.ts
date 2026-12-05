/** Ordered schema migrations. Index + 1 is the resulting PRAGMA user_version. Never edit a shipped entry. */
export const migrations: string[] = [
  `
  CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    source_type TEXT,
    source_playlist_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT,
    duration_ms INTEGER,
    isrc TEXT,
    version_label TEXT,
    source_metadata_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, position)
  );
  `,
  `
  CREATE TABLE candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    rank INTEGER NOT NULL,
    provider TEXT NOT NULL,
    provider_item_id TEXT NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT,
    duration_ms INTEGER,
    release_year INTEGER,
    version_label TEXT,
    source_url TEXT NOT NULL,
    score INTEGER NOT NULL,
    score_reasons_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (track_id, provider, provider_item_id)
  );
  CREATE INDEX candidates_track ON candidates (track_id, rank);
  ALTER TABLE tracks ADD COLUMN match_status TEXT NOT NULL DEFAULT 'pending';
  ALTER TABLE tracks ADD COLUMN auto_status TEXT;
  ALTER TABLE tracks ADD COLUMN match_manual INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tracks ADD COLUMN match_message TEXT;
  ALTER TABLE tracks ADD COLUMN selected_candidate_id INTEGER REFERENCES candidates(id) ON DELETE SET NULL;
  ALTER TABLE tracks ADD COLUMN matched_at TEXT;
  `,
  `
  CREATE TABLE audio_downloads (
    track_id INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    video_id TEXT,
    title TEXT,
    artist TEXT,
    duration_ms INTEGER,
    score INTEGER,
    score_reasons_json TEXT,
    source_url TEXT,
    file_path TEXT,
    message TEXT,
    updated_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE track_analysis (
    track_id INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    file_mtime_ms INTEGER NOT NULL,
    analyzer_version INTEGER NOT NULL,
    result_json TEXT,
    low_confidence INTEGER NOT NULL DEFAULT 0,
    tags_written INTEGER NOT NULL DEFAULT 0,
    message TEXT,
    updated_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE track_cues (
    track_id INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
    cues_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE track_cues ADD COLUMN downbeat_sec REAL;
  `,
  `
  CREATE TABLE dj_sets (
    project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    settings_json TEXT NOT NULL,
    entries_json TEXT NOT NULL,
    removed_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
];
