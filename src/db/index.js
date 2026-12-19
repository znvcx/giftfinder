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
  // Les cadeaux déjà réservés rejoignent la prochaine fête ; date() range le 29 février des années ordinaires au 1er mars.
  ['ideas', 'event', 'TEXT', `UPDATE ideas SET event = (
      SELECT CASE WHEN ideas.occasion LIKE 'anniv%' AND p.birthday IS NOT NULL
        THEN 'anniversaire:' || CASE WHEN date(strftime('%Y', 'now') || '-' || p.birthday) >= date('now') THEN date(strftime('%Y', 'now') || '-' || p.birthday) ELSE date((strftime('%Y', 'now') + 1) || '-' || p.birthday) END
        ELSE 'noel:' || (strftime('%Y', 'now') + (strftime('%m-%d', 'now') > '12-25')) || '-12-25' END
      FROM people p WHERE p.id = ideas.person_id) WHERE status = 'reserved'`],
  ['ideas', 'progress', "TEXT NOT NULL DEFAULT 'chosen' CHECK (progress IN ('chosen', 'bought', 'wrapped'))"],
  ['ideas', 'paid', 'REAL'],
  ['ideas', 'reason', "TEXT CHECK (reason IN ('price', 'style', 'plain', 'seen'))"],
  ['ideas', 'feedback', "TEXT CHECK (feedback IN ('love', 'good', 'meh', 'swapped', 'unknown'))"],
  ['ideas', 'feedback_learned', "TEXT NOT NULL DEFAULT '[]'"],
  ['ideas', 'shared', 'INTEGER NOT NULL DEFAULT 0'],
  ['ideas', 'card', 'TEXT'],
  ['ideas', 'quick', 'TEXT'],
  ['users', 'asked_week', 'TEXT'],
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
