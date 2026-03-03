import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import { getCoreDb, getMemoryDb } from './db';

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function ensureMigrationsTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `);
}

function getAppliedMigrations(db: Database.Database): Set<string> {
  ensureMigrationsTable(db);
  const rows = db.prepare('SELECT name FROM _migrations').all() as { name: string }[];
  return new Set(rows.map(r => r.name));
}

function applyMigration(db: Database.Database, name: string, sql: string): void {
  db.transaction(() => {
    db.exec(sql);
    db.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(name, Date.now());
  })();
  console.log(`  ✓ Applied migration: ${name}`);
}

function runMigrations(db: Database.Database, prefix: string): void {
  const applied = getAppliedMigrations(db);
  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter(f => f.startsWith(prefix) && f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');
    applyMigration(db, file, sql);
  }
}

export function migrateAll(): void {
  console.log('Running core database migrations...');
  runMigrations(getCoreDb(), '001');

  console.log('Running memory database migrations...');
  runMigrations(getMemoryDb(), '002');

  console.log('Running v2 architecture migrations...');
  runMigrations(getCoreDb(), '003');

  console.log('All migrations complete.');
}

// Allow running standalone: tsx src/core/storage/migrate.ts
if (require.main === module) {
  migrateAll();
}
