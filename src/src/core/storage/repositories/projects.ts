import type { Database } from '../database';
import type { Project } from '../../../shared/types/api';

interface ProjectRow {
  id: number;
  name: string;
  source_type: string | null;
  created_at: string;
  updated_at: string;
}

const toProject = (r: ProjectRow): Project => ({
  id: r.id,
  name: r.name,
  sourceType: r.source_type,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const COLUMNS = 'id, name, source_type, created_at, updated_at';

export function createProjectsRepository(db: Database) {
  return {
    list(): Project[] {
      const rows = db
        .prepare(`SELECT ${COLUMNS} FROM projects ORDER BY updated_at DESC, id DESC`)
        .all() as unknown as ProjectRow[];
      return rows.map(toProject);
    },
    get(id: number): Project | null {
      const row = db.prepare(`SELECT ${COLUMNS} FROM projects WHERE id = ?`).get(id) as unknown as ProjectRow | undefined;
      return row ? toProject(row) : null;
    },
    create(name: string): Project {
      const now = new Date().toISOString();
      const row = db
        .prepare(
          `INSERT INTO projects (name, created_at, updated_at) VALUES (?, ?, ?) RETURNING ${COLUMNS}`,
        )
        .get(name, now, now) as unknown as ProjectRow;
      return toProject(row);
    },
    delete(id: number): void {
      db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    },
  };
}
