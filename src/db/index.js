import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF; PRAGMA secure_delete = ON;');
db.exec(fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8'));

// Colonnes ajoutées après la première version : une base existante les reçoit au démarrage.
const ADDED = [
  ['ideas', 'wished', "TEXT CHECK (wished IN ('self', 'others'))"],
  ['ideas', 'withdrawn', 'INTEGER NOT NULL DEFAULT 0'],
  ['ideas', 'read', 'INTEGER NOT NULL DEFAULT 0'],
  ['ideas', 'url', 'TEXT'],
  ['ideas', 'site', 'TEXT'],
  ['ideas', 'details', 'TEXT'],
  ['ideas', 'detail_by', "TEXT CHECK (detail_by IN ('self', 'others'))"],
  ['ideas', 'criteria_self', 'TEXT'],
  ['ideas', 'criteria_others', 'TEXT'],
  ['custom_topics', 'read', 'INTEGER NOT NULL DEFAULT 0'],
  ['answers', 'nuance', "TEXT CHECK (nuance IN ('love', 'depends'))"],
  ['answers', 'learned', "TEXT NOT NULL DEFAULT '[]'"],
  // Objets venus d'une note ou d'un cadeau offert : le profil en a déjà tiré parti.
  ['belongings', 'read', 'INTEGER NOT NULL DEFAULT 0', "UPDATE belongings SET read = 1 WHERE origin LIKE 'note:%' OR origin LIKE 'i:%' OR origin IN (SELECT 'idea:' || uuid FROM ideas WHERE status = 'given')"],
];
for (const [table, column, type, fill] of ADDED) {
  if (db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) continue;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  if (fill) db.exec(fill);
}

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}

const clean = (params) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p));

export const q = {
  one: (sql, ...p) => stmt(sql).get(...clean(p)),
  all: (sql, ...p) => stmt(sql).all(...clean(p)),
  run: (sql, ...p) => stmt(sql).run(...clean(p)),
};

/** Exécute fn (synchrone) dans une transaction ; un tx imbriqué rejoint la transaction en cours. */
let depth = 0;
export function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN');
  depth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}

/** Horodatage SQLite (UTC, "YYYY-MM-DD HH:MM:SS"), décalé de offsetMs. */
export const now = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString().replace('T', ' ').slice(0, 19);
export const uuid = () => crypto.randomUUID();
