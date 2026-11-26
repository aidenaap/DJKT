import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type Database } from '../../src/core/storage/database';
import { migrations } from '../../src/core/storage/migrations';
import { createProjectsRepository } from '../../src/core/storage/repositories/projects';
import { createSettingsRepository } from '../../src/core/storage/repositories/settings';
import { createTracksRepository } from '../../src/core/storage/repositories/tracks';
import type { ImportedTrack } from '../../src/core/playlist/types';
import { DEFAULT_SETTINGS } from '../../src/shared/validation/schemas';

let db: Database;
afterEach(() => db?.close());

describe('database', () => {
  it('applies every migration and records the version', () => {
    db = openDatabase(':memory:');
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: migrations.length });
  });

  it('persists projects and settings across reopen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lpm-'));
    const file = join(dir, 'library.db');
    try {
      const first = openDatabase(file);
      createProjectsRepository(first).create('Road trip');
      createSettingsRepository(first).update({ theme: 'dark' });
      first.close();

      db = openDatabase(file);
      expect(createProjectsRepository(db).list().map((p) => p.name)).toEqual(['Road trip']);
      expect(createSettingsRepository(db).get().theme).toBe('dark');
      db.close();
      db = openDatabase(':memory:'); // file must be released before cleanup; afterEach closes this one
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('projects repository', () => {
  it('creates, lists newest first, and deletes', () => {
    db = openDatabase(':memory:');
    const repo = createProjectsRepository(db);
    const a = repo.create('First');
    const b = repo.create('Second');
    expect(repo.list().map((p) => p.id)).toEqual([b.id, a.id]);
    repo.delete(a.id);
    expect(repo.list().map((p) => p.name)).toEqual(['Second']);
  });
});

describe('tracks repository', () => {
  const track = (title: string): ImportedTrack => ({ title, artist: 'A', album: null, durationMs: null, isrc: null, sourceMetadata: {} });

  it('replaces a playlist in order and records the source type', () => {
    db = openDatabase(':memory:');
    const projects = createProjectsRepository(db);
    const tracks = createTracksRepository(db);
    const project = projects.create('Set');
    tracks.replaceForProject(project.id, 'csv', [track('Old')]);
    const saved = tracks.replaceForProject(project.id, 'json', [track('B'), track('A')]);
    expect(saved.map((t) => [t.position, t.title])).toEqual([[1, 'B'], [2, 'A']]);
    expect(projects.get(project.id)?.sourceType).toBe('json');
  });

  it('rejects a missing project and deletes tracks with their project', () => {
    db = openDatabase(':memory:');
    const projects = createProjectsRepository(db);
    const tracks = createTracksRepository(db);
    expect(() => tracks.replaceForProject(99, 'csv', [track('X')])).toThrow(/no longer exists/);
    const project = projects.create('Set');
    tracks.replaceForProject(project.id, 'csv', [track('X')]);
    projects.delete(project.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM tracks').get()).toEqual({ n: 0 });
  });
});

describe('settings repository', () => {
  it('returns defaults when nothing is stored', () => {
    db = openDatabase(':memory:');
    expect(createSettingsRepository(db).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('rejects an invalid combination and keeps the previous values', () => {
    db = openDatabase(':memory:');
    const repo = createSettingsRepository(db);
    expect(() => repo.update({ reviewThreshold: 95 })).toThrow(/lower than/);
    expect(repo.get().reviewThreshold).toBe(DEFAULT_SETTINGS.reviewThreshold);
  });

  it('falls back to defaults if the stored data is corrupt', () => {
    db = openDatabase(':memory:');
    db.prepare("INSERT INTO settings VALUES ('searchTimeoutSeconds', '9999', '')").run();
    expect(createSettingsRepository(db).get()).toEqual(DEFAULT_SETTINGS);
  });
});
