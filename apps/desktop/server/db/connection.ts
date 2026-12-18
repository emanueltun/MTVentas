import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export interface OpenDatabaseOptions {
  filePath: string;
  synchronous?: 'NORMAL' | 'FULL';
}

export function openDatabase(options: OpenDatabaseOptions): Database.Database {
  if (options.filePath !== ':memory:') {
    fs.mkdirSync(path.dirname(options.filePath), { recursive: true });
  }
  const db = new Database(options.filePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma(`synchronous = ${options.synchronous ?? 'FULL'}`);
  return db;
}
