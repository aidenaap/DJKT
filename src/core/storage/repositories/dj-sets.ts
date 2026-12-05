import type { Database } from '../database';
import { setSettingsSchema, type SetEdit } from '../../../shared/validation/schemas';

type SavedSet = Omit<SetEdit, 'projectId'>;

/** One DJ set per project: its settings, tracks in order with their locks, and the tracks the user removed. */
export function createDjSetsRepository(db: Database) {
  return {
    get(projectId: number): SavedSet | null {
      const row = db.prepare('SELECT settings_json, entries_json, removed_json FROM dj_sets WHERE project_id = ?').get(projectId) as
        | { settings_json: string; entries_json: string; removed_json: string }
        | undefined;
      if (!row) return null;
      // Settings saved by an older version fall back to defaults field by field.
      const settings = setSettingsSchema.safeParse(JSON.parse(row.settings_json));
      return { settings: settings.success ? settings.data : setSettingsSchema.parse({}), entries: JSON.parse(row.entries_json), removed: JSON.parse(row.removed_json) };
    },
    save(projectId: number, set: SavedSet): void {
      db.prepare('INSERT OR REPLACE INTO dj_sets (project_id, settings_json, entries_json, removed_json, updated_at) VALUES (?, ?, ?, ?, ?)').run(
        projectId,
        JSON.stringify(set.settings),
        JSON.stringify(set.entries),
        JSON.stringify(set.removed),
        new Date().toISOString(),
      );
    },
  };
}
