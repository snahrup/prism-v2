import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { app } from 'electron';

let _coreDb: Database.Database | null = null;
let _memoryDb: Database.Database | null = null;

function getDataDir(): string {
  try {
    return path.join(app.getPath('userData'), 'v2');
  } catch {
    // Fallback for non-Electron contexts (tests, standalone core)
    return path.join(process.env.APPDATA || process.env.HOME || '.', 'prism', 'v2');
  }
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function openDb(filepath: string): Database.Database {
  ensureDir(path.dirname(filepath));
  const db = new Database(filepath);
  // Performance pragmas for single-user desktop app
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

/** Core database — agent bus messages, agent health, sessions, config */
export function getCoreDb(): Database.Database {
  if (!_coreDb) {
    _coreDb = openDb(path.join(getDataDir(), 'core.db'));
  }
  return _coreDb;
}

/** Memory database — persistent memories, FTS5 index */
export function getMemoryDb(): Database.Database {
  if (!_memoryDb) {
    _memoryDb = openDb(path.join(getDataDir(), 'memory.db'));
  }
  return _memoryDb;
}

/** Graceful shutdown — close all connections */
export function closeAll(): void {
  if (_coreDb) {
    _coreDb.pragma('wal_checkpoint(TRUNCATE)');
    _coreDb.close();
    _coreDb = null;
  }
  if (_memoryDb) {
    _memoryDb.pragma('wal_checkpoint(TRUNCATE)');
    _memoryDb.close();
    _memoryDb = null;
  }
}

/** Run periodic WAL checkpoint (call every 5 min from app lifecycle) */
export function walCheckpoint(): void {
  _coreDb?.pragma('wal_checkpoint(PASSIVE)');
  _memoryDb?.pragma('wal_checkpoint(PASSIVE)');
}
