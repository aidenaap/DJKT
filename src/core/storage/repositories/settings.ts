import type { Database } from '../database';
import { DEFAULT_SETTINGS, settingsSchema, type Settings, type SettingsPatch } from '../../../shared/validation/schemas';

export function createSettingsRepository(db: Database) {
  function get(): Settings {
    const rows = db.prepare('SELECT key, value_json FROM settings').all() as { key: string; value_json: string }[];
    const stored = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value_json)]));
    // Fall back to defaults if stored values are invalid (e.g. hand-edited database).
    const parsed = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...stored });
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  }

  function update(patch: SettingsPatch): Settings {
    const next = settingsSchema.parse({ ...get(), ...patch });
    const now = new Date().toISOString();
    const upsert = db.prepare(
      'INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    );
    db.exec('BEGIN');
    try {
      for (const key of Object.keys(patch) as (keyof Settings)[]) upsert.run(key, JSON.stringify(next[key]), now);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return next;
  }

  return { get, update };
}
