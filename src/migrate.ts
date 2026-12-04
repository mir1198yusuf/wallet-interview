import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { db } from './db.ts';

export function runMigrations(database: DatabaseSync): string[] {
  database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  const applied = new Set(
    (database.prepare('SELECT name FROM schema_migrations').all() as Array<{ name: string }>).map((row) => row.name),
  );
  const directory = fileURLToPath(new URL('../migrations/', import.meta.url));
  const files = readdirSync(directory).filter((name) => /^\d{3}_.+\.sql$/.test(name)).sort();
  const newlyApplied: string[] = [];

  for (const name of files) {
    if (applied.has(name)) continue;
    const sql = readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(sql);
      database.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(name);
      database.exec('COMMIT');
      newlyApplied.push(name);
      console.log(`applied ${name}`);
    } catch (err) {
      database.exec('ROLLBACK');
      console.error(`migration ${name} failed: ${String(err)}`);
      throw err;
    }
  }
  if (newlyApplied.length === 0) console.log('no new migrations');
  return newlyApplied;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    runMigrations(db);
  } catch {
    process.exitCode = 1;
  }
}
