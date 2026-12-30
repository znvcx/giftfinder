import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { LEGACY_TOPIC_IDS } from '../data/taxonomy.js';
import { fold } from '../lib/util.js';
import { leavePerson } from '../services/people-core.js';

let _db = null;
const cache = new Map();

/** Ouvre la base SQLite et applique les migrations si ce n'est pas déjà fait. */
export function initDb() {
  if (_db) return _db;
  const instance = new DatabaseSync(config.dbPath);
  instance.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF; PRAGMA secure_delete = ON;');
  // LIKE et lower() de SQLite distinguent « é » de « e » et de « É » : la recherche passe par fold().
  instance.function('fold', { deterministic: true }, fold);
  instance.exec(fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8'));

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
    ['users', 'instance_keys', 'INTEGER NOT NULL DEFAULT 1'],
    ['people', 'birth_year', 'INTEGER'],
    ['people', 'specs_self', 'TEXT'],
    ['people', 'specs_others', 'TEXT'],
    ['members', 'pinned', 'INTEGER NOT NULL DEFAULT 0'],
    ['notes', 'pinned', 'INTEGER NOT NULL DEFAULT 0'],
    ['ideas', 'priority', 'INTEGER NOT NULL DEFAULT 0'],
    ['ideas', 'restricted', 'INTEGER NOT NULL DEFAULT 0'],
    ['gift_shares', 'paid', 'INTEGER NOT NULL DEFAULT 0'],
    ['invites', 'share_self', 'INTEGER NOT NULL DEFAULT 0'],
    // Objets venus d'une note ou d'un cadeau offert : le profil en a déjà tiré parti.
    ['belongings', 'read', 'INTEGER NOT NULL DEFAULT 0', "UPDATE belongings SET read = 1 WHERE origin LIKE 'note:%' OR origin LIKE 'i:%' OR origin IN (SELECT 'idea:' || uuid FROM ideas WHERE status = 'given')"],
  ];
  for (const [table, column, type, fill] of ADDED) {
    if (instance.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) continue;
    instance.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    if (fill) instance.exec(fill);
  }

  // Inscriptions : l'ancien réglage oui ou non devient un choix à trois modes.
  instance.exec(`INSERT OR IGNORE INTO settings (key, value) SELECT 'registrationMode', CASE value WHEN 'false' THEN '"closed"' ELSE '"open"' END FROM settings WHERE key = 'allowRegistration';
  DELETE FROM settings WHERE key = 'allowRegistration';`);

  // Migration des identifiants français de la taxonomie vers les slugs anglais.
  if (!instance.prepare("SELECT value FROM settings WHERE key = 'topic_slugs_en'").get()) {
    const mapId = (id) => LEGACY_TOPIC_IDS[id] || id;
    const mapArr = (raw, fn) => {
      try {
        const arr = JSON.parse(raw || '[]');
        return Array.isArray(arr) ? JSON.stringify(arr.map(fn)) : raw;
      } catch {
        return raw;
      }
    };
    instance.exec('BEGIN');
    try {
      for (const r of instance.prepare('SELECT id, parent FROM topic_edits').all()) {
        const nid = mapId(r.id);
        const nparent = r.parent ? mapId(r.parent) : null;
        if (nid !== r.id || nparent !== r.parent) {
          if (nid !== r.id) instance.prepare('DELETE FROM topic_edits WHERE id = ?').run(nid);
          instance.prepare('UPDATE topic_edits SET id = ?, parent = ? WHERE id = ?').run(nid, nparent, r.id);
        }
      }
      for (const r of instance.prepare('SELECT person_id, topic, source FROM interests').all()) {
        const nt = mapId(r.topic);
        if (nt === r.topic) continue;
        if (instance.prepare('SELECT 1 FROM interests WHERE person_id = ? AND topic = ? AND source = ?').get(r.person_id, nt, r.source)) {
          instance.prepare('DELETE FROM interests WHERE person_id = ? AND topic = ? AND source = ?').run(r.person_id, r.topic, r.source);
        } else {
          instance.prepare('UPDATE interests SET topic = ? WHERE person_id = ? AND topic = ? AND source = ?').run(nt, r.person_id, r.topic, r.source);
        }
      }
      for (const r of instance.prepare('SELECT uuid, parent FROM custom_topics').all()) {
        const np = mapId(r.parent);
        if (np !== r.parent) instance.prepare('UPDATE custom_topics SET parent = ? WHERE uuid = ?').run(np, r.uuid);
      }
      for (const r of instance.prepare('SELECT person_id, key, source, learned FROM answers').all()) {
        const nk = r.key.startsWith('t:') ? `t:${mapId(r.key.slice(2))}` : r.key;
        const nl = mapArr(r.learned, mapId);
        if (nk !== r.key || nl !== r.learned) {
          if (nk !== r.key && instance.prepare('SELECT 1 FROM answers WHERE person_id = ? AND key = ? AND source = ?').get(r.person_id, nk, r.source)) {
            instance.prepare('DELETE FROM answers WHERE person_id = ? AND key = ? AND source = ?').run(r.person_id, r.key, r.source);
          } else {
            instance.prepare('UPDATE answers SET key = ?, learned = ? WHERE person_id = ? AND key = ? AND source = ?').run(nk, nl, r.person_id, r.key, r.source);
          }
        }
      }
      for (const r of instance.prepare('SELECT uuid, learned FROM notes').all()) {
        const nl = mapArr(r.learned, (x) => (x && x.type === 'topic' ? { ...x, id: mapId(x.id) } : x));
        if (nl !== r.learned) instance.prepare('UPDATE notes SET learned = ? WHERE uuid = ?').run(nl, r.uuid);
      }
      for (const r of instance.prepare('SELECT uuid, feedback_learned FROM ideas').all()) {
        const nl = mapArr(r.feedback_learned, (x) => (x && x.id ? { ...x, id: mapId(x.id) } : x));
        if (nl !== r.feedback_learned) instance.prepare('UPDATE ideas SET feedback_learned = ? WHERE uuid = ?').run(nl, r.uuid);
      }
      instance.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('topic_slugs_en', '1')").run();
      instance.exec('COMMIT');
    } catch (err) {
      instance.exec('ROLLBACK');
      throw err;
    }
  }

  _db = instance;

  // Migration : retire tout compte resté inscrit comme proche de sa propre fiche (anciennes fusions).
  for (const m of instance.prepare('SELECT m.person_id, m.user_id FROM members m JOIN people p ON p.id = m.person_id WHERE p.self_user_id = m.user_id').all()) {
    leavePerson(m.person_id, m.user_id);
  }

  const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dateInYear = (year, mmdd) => (mmdd === '02-29' && !isLeap(year) ? `${year}-03-01` : `${year}-${mmdd}`);

  // Migration : budget d'anniversaire par proche (anniversaire:AAAA-MM-JJ -> anniversaire:AAAA-MM-JJ:<person_uuid>).
  const legacyBdayBudgets = instance.prepare("SELECT user_id, event, amount FROM event_budgets WHERE event GLOB 'anniversaire:[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'").all();
  if (legacyBdayBudgets.length) {
    const ins = instance.prepare('INSERT OR IGNORE INTO event_budgets (user_id, event, amount) VALUES (?, ?, ?)');
    const del = instance.prepare('DELETE FROM event_budgets WHERE user_id = ? AND event = ?');
    const peopleOf = instance.prepare('SELECT p.uuid, p.birthday FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? AND p.birthday IS NOT NULL');
    instance.exec('BEGIN');
    try {
      for (const b of legacyBdayBudgets) {
        const year = Number(b.event.slice(13, 17));
        const day = b.event.slice(13);
        const matches = peopleOf.all(b.user_id).filter((p) => dateInYear(year, p.birthday) === day);
        for (const p of matches) ins.run(b.user_id, `${b.event}:${p.uuid}`, b.amount);
        del.run(b.user_id, b.event);
      }
      instance.exec('COMMIT');
    } catch (err) {
      instance.exec('ROLLBACK');
      throw err;
    }
  }

  // Migration : fêtes personnalisées datées (custom:<uuid> -> custom:<uuid>:AAAA-MM-JJ).
  const legacyCustomIdeas = instance.prepare("SELECT uuid, event, status, date(COALESCE(updated_at, created_at)) AS ref FROM ideas WHERE event LIKE 'custom:%' AND event NOT LIKE 'custom:%:%'").all();
  const legacyCustomBudgets = instance.prepare("SELECT user_id, event, amount FROM event_budgets WHERE event LIKE 'custom:%' AND event NOT LIKE 'custom:%:%'").all();
  if (legacyCustomIdeas.length || legacyCustomBudgets.length) {
    const findEv = instance.prepare('SELECT uuid, event_date, recurring FROM custom_events WHERE uuid = ?');
    const updIdea = instance.prepare('UPDATE ideas SET event = ? WHERE uuid = ?');
    const insBudget = instance.prepare('INSERT OR IGNORE INTO event_budgets (user_id, event, amount) VALUES (?, ?, ?)');
    const delBudget = instance.prepare('DELETE FROM event_budgets WHERE user_id = ? AND event = ?');
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayYear = Number(todayIso.slice(0, 4));
    instance.exec('BEGIN');
    try {
      for (const i of legacyCustomIdeas) {
        const ev = findEv.get(i.event.slice(7));
        if (!ev) continue;
        let occ = ev.event_date;
        if (ev.recurring) {
          const ref = i.ref || todayIso;
          const refYear = Number(ref.slice(0, 4));
          const mmdd = ev.event_date.slice(5);
          const inRef = dateInYear(refYear, mmdd);
          occ = i.status === 'given'
            ? (inRef <= ref ? inRef : dateInYear(refYear - 1, mmdd))
            : (inRef >= ref ? inRef : dateInYear(refYear + 1, mmdd));
          if (occ < ev.event_date) occ = ev.event_date;
        }
        updIdea.run(`custom:${ev.uuid}:${occ}`, i.uuid);
      }
      for (const b of legacyCustomBudgets) {
        const ev = findEv.get(b.event.slice(7));
        if (ev) {
          let occ = ev.event_date;
          if (ev.recurring) {
            const mmdd = ev.event_date.slice(5);
            const inThisYear = dateInYear(todayYear, mmdd);
            occ = inThisYear >= todayIso ? inThisYear : dateInYear(todayYear + 1, mmdd);
          }
          insBudget.run(b.user_id, `custom:${ev.uuid}:${occ}`, b.amount);
        }
        delBudget.run(b.user_id, b.event);
      }
      instance.exec('COMMIT');
    } catch (err) {
      instance.exec('ROLLBACK');
      throw err;
    }
  }

  return _db;
}

/** Ferme la base SQLite si elle est ouverte et vide le cache de requêtes préparées. */
export function closeDb() {
  if (!_db) return;
  const instance = _db;
  _db = null;
  cache.clear();
  instance.close();
}

/** Proxy paresseux : aucun effet de bord à l'import, initialisation à la première utilisation ou via initDb(). */
export const db = new Proxy({}, {
  get(_target, prop) {
    if (prop === 'close') return () => closeDb();
    const instance = initDb();
    const value = instance[prop];
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = initDb().prepare(sql);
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
  const instance = initDb();
  if (depth > 0) return fn();
  instance.exec('BEGIN');
  depth++;
  try {
    const result = fn();
    instance.exec('COMMIT');
    return result;
  } catch (err) {
    instance.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}

/** Horodatage SQLite (UTC, "YYYY-MM-DD HH:MM:SS"), décalé de offsetMs. */
export const now = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString().replace('T', ' ').slice(0, 19);
export const uuid = () => crypto.randomUUID();
