// Recherche globale : respecte strictement la confidentialité et la visibilité de chaque élément.
import { q } from '../db/index.js';
import { cleanText, fold } from '../lib/util.js';
import { ideaSeen } from './people.js';

export function searchAll(user, rawQuery) {
  const needle = fold(cleanText(rawQuery, 80));
  if (needle.length < 2) return [];
  const me = user.id;
  const has = (col) => `instr(fold(${col}), ?) > 0`;
  const results = [];
  // Son propre profil n'est pas dans members : il se cherche à part, et seulement dans ce qu'on a écrit soi-même.
  const reach = (table) => `JOIN people p ON p.id = ${table}.person_id LEFT JOIN members m ON m.person_id = p.id AND m.user_id = ?
     WHERE ((p.self_user_id = ? AND ${table}.source = 'self') OR (p.self_user_id IS NOT ? AND m.user_id IS NOT NULL))`;
  // Proches (noms & repères)
  for (const p of q.all(
    `SELECT p.uuid, p.name, p.specs_self, p.self_user_id = ? AS mine, CASE WHEN p.self_user_id = ? THEN NULL ELSE p.specs_others END AS specs_others
     FROM people p LEFT JOIN members m ON m.person_id = p.id AND m.user_id = ?
     WHERE (p.self_user_id = ? OR m.user_id IS NOT NULL)
       AND (${has('p.name')} OR ${has('p.specs_self')} OR (p.self_user_id IS NOT ? AND ${has('p.specs_others')}))
     LIMIT 10`,
    me, me, me, me, needle, needle, me, needle
  )) {
    const specs = [p.specs_others, p.specs_self].find((x) => fold(x).includes(needle));
    results.push({ kind: 'person', personId: p.uuid, personName: p.name, title: p.name, snippet: specs ? specs.slice(0, 120) : (p.mine ? 'Ton profil' : 'Fiche du proche'), href: `#/p/${p.uuid}` });
  }
  // Ses propres demandes : ni les idées des proches, ni leurs critères, ni les détails qu'ils ont ajoutés.
  for (const i of q.all(
    `SELECT i.title, p.uuid AS person_id, p.name AS person_name
     FROM ideas i JOIN people p ON p.id = i.person_id
     WHERE p.self_user_id = ? AND i.wished = 'self' AND i.withdrawn = 0
       AND (${has('i.title')} OR ${has('i.criteria_self')} OR (i.detail_by = 'self' AND ${has('i.details')}))
     ORDER BY i.created_at DESC LIMIT 15`,
    me, needle, needle, needle
  )) {
    results.push({ kind: 'wish', personId: i.person_id, personName: i.person_name, title: i.title, snippet: `Demande · ${i.person_name}`, href: `#/p/${i.person_id}/wishes` });
  }
  // Idées & demandes des proches : les mêmes que dans leur onglet Idées
  for (const i of q.all(
    `SELECT i.title, i.wished, p.uuid AS person_id, p.name AS person_name
     FROM ideas i JOIN members m ON m.person_id = i.person_id AND m.user_id = ? JOIN people p ON p.id = i.person_id
     WHERE p.self_user_id IS NOT ?
       AND ((i.status IN ('kept', 'reserved', 'given') AND NOT (i.withdrawn = 1 AND i.status = 'kept')) OR (i.status = 'new' AND i.author_id = ?))
       AND ${ideaSeen()}
       AND (${has('i.title')} OR ${has('i.details')} OR ${has('i.criteria_others')} OR ${has('i.criteria_self')})
     ORDER BY i.updated_at DESC LIMIT 15`,
    me, me, me, me, needle, needle, needle, needle
  )) {
    results.push({ kind: i.wished ? 'wish' : 'idea', personId: i.person_id, personName: i.person_name, title: i.title, snippet: `${i.wished ? 'Demande' : 'Idée'} · ${i.person_name}`, href: `#/p/${i.person_id}/ideas` });
  }
  // Notes du carnet
  for (const n of q.all(
    `SELECT n.text, n.happened_on, p.uuid AS person_id, p.name AS person_name
     FROM notes n ${reach('n')} AND ${has('n.text')} ORDER BY n.happened_on DESC LIMIT 15`,
    me, me, me, needle
  )) {
    results.push({ kind: 'note', personId: n.person_id, personName: n.person_name, title: n.text.slice(0, 100), snippet: `Note · ${n.person_name} · ${n.happened_on}`, href: `#/p/${n.person_id}/notebook` });
  }
  // Objets possédés
  for (const b of q.all(
    `SELECT b.label, p.uuid AS person_id, p.name AS person_name
     FROM belongings b ${reach('b')} AND ${has('b.label')} LIMIT 10`,
    me, me, me, needle
  )) {
    results.push({ kind: 'belonging', personId: b.person_id, personName: b.person_name, title: b.label, snippet: `Déjà possédé · ${b.person_name}`, href: `#/p/${b.person_id}/belongings` });
  }
  return results;
}
