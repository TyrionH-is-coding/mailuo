import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { check } from './errors.mjs';

export function openState(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const primary = join(directory, 'state.sqlite');
  const backup = join(directory, 'state.backup.sqlite');
  const restore = !existsSync(primary) && existsSync(backup);
  const db = new DatabaseSync(primary, { timeout: 5000 });
  try {
    db.prepare('ATTACH DATABASE ? AS previous').run(backup);
    // Rollback journals make the commit atomic across both database files.
    db.exec(`
      PRAGMA main.journal_mode = DELETE;
      PRAGMA previous.journal_mode = DELETE;
      PRAGMA main.synchronous = EXTRA;
      PRAGMA previous.synchronous = EXTRA;
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS main.state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision INTEGER NOT NULL, projects TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS previous.state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision INTEGER NOT NULL, projects TEXT NOT NULL
      ) STRICT;
      INSERT OR IGNORE INTO main.state SELECT * FROM previous.state;
      INSERT OR IGNORE INTO main.state VALUES (1, 0, '[]');
      INSERT OR IGNORE INTO previous.state SELECT * FROM main.state;
      COMMIT;
    `);
    if (restore) console.warn('主数据库缺失，已从上一次备份恢复。');
    const read = db.prepare('SELECT revision, projects FROM main.state WHERE id = 1');
    const version = db.prepare('SELECT revision FROM main.state WHERE id = 1');
    const update = db.prepare('UPDATE main.state SET projects = ?, revision = revision + 1 WHERE id = 1');
    const snapshot = 'INSERT OR REPLACE INTO previous.state SELECT * FROM main.state';
    return {
      get() {
        const { revision, projects } = read.get();
        return { revision, projects: JSON.parse(projects) };
      },
      put({ revision, projects }) {
        check(Number.isSafeInteger(revision) && revision >= 0 && Array.isArray(projects),
          '请提供有效的版本号和项目列表。');
        const value = JSON.stringify(projects);
        db.exec('BEGIN IMMEDIATE');
        try {
          check(version.get().revision === revision, '其他窗口已保存更新，请刷新页面后再试。', 409);
          if (revision > 0) db.exec(snapshot);
          update.run(value);
          if (revision === 0) db.exec(snapshot);
          db.exec('COMMIT');
          return { revision: revision + 1 };
        } catch (error) {
          if (db.isTransaction) db.exec('ROLLBACK');
          throw error;
        }
      },
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
