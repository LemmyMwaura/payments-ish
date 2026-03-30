import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import { dirname } from 'path';

export const openDatabase = (dbPath) => {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS charges (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      amount REAL NOT NULL,
      phone_number TEXT NOT NULL,
      currency TEXT NOT NULL,
      provider TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_ref TEXT,
      error_message TEXT,
      initiated_at INTEGER,
      next_poll_at INTEGER,
      poll_attempt INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_charges_pending_init
      ON charges (status, provider_ref)
      WHERE provider_ref IS NULL AND status = 'pending';
    CREATE INDEX IF NOT EXISTS idx_charges_poll_due
      ON charges (status, next_poll_at)
      WHERE status = 'pending' AND next_poll_at IS NOT NULL;
  `);
  return db;
}
