'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

function openDatabase(dataDir) {
  const db = new DatabaseSync(process.env.DB_FILE || path.join(dataDir, 'praxis.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS staff (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name  TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('admin','arzt','empfang')),
      password_hash TEXT NOT NULL,
      active        INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Sämtliche personenbezogenen Daten liegen ausschließlich verschlüsselt in data_enc
    CREATE TABLE IF NOT EXISTS patients (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_no  TEXT NOT NULL UNIQUE,
      status      TEXT NOT NULL DEFAULT 'neu' CHECK (status IN ('neu','aktiv','archiviert')),
      source      TEXT NOT NULL DEFAULT 'online',
      data_enc    TEXT NOT NULL,
      consent_enc TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id   INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      number       TEXT NOT NULL UNIQUE,
      invoice_date TEXT NOT NULL,
      total_cents  INTEGER NOT NULL,
      status       TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','bezahlt','storniert')),
      data_enc     TEXT NOT NULL,
      created_by   INTEGER REFERENCES staff(id),
      created_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS prescriptions (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      number     TEXT NOT NULL UNIQUE,
      rx_date    TEXT NOT NULL,
      data_enc   TEXT NOT NULL,
      created_by INTEGER REFERENCES staff(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      ts        TEXT NOT NULL DEFAULT (datetime('now')),
      staff_id  INTEGER,
      action    TEXT NOT NULL,
      target    TEXT,
      ip        TEXT
    );

    CREATE TABLE IF NOT EXISTS counters (
      name  TEXT PRIMARY KEY,
      value INTEGER NOT NULL
    );
  `);
  return db;
}

/** Fortlaufende Nummern je Jahr, z. B. RE-2026-0007 */
function nextNumber(db, prefix) {
  const year = new Date().getFullYear();
  const name = `${prefix}-${year}`;
  db.prepare('INSERT INTO counters(name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1').run(name);
  const { value } = db.prepare('SELECT value FROM counters WHERE name = ?').get(name);
  return `${name}-${String(value).padStart(4, '0')}`;
}

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { openDatabase, nextNumber, tx };
