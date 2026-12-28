// Socle commun aux services circle et groups (sans dépendance circulaire).
import { q, tx, uuid } from '../db/index.js';
import { HttpError } from '../lib/util.js';

export const PALETTES = 8;

/** Lien réciproque : ce que représente l'auteur (O) pour la personne (P) quand O dit que P est `rel`. */
export function inverseRelation(rel) {
  switch (rel) {
    case 'conjoint':
      return 'conjoint';
    case 'enfant':
      return 'parent';
    case 'parent':
      return 'enfant';
    case 'fratrie':
      return 'fratrie';
    case 'petit-enfant':
      return 'grand-parent';
    case 'grand-parent':
      return 'petit-enfant';
    case 'famille':
      return 'famille';
    case 'ami':
      return 'ami';
    case 'collegue':
      return 'collegue';
    default:
      return 'autre';
  }
}

/** Le profil que chaque compte remplit pour lui-même. */
export function ensureSelf(user) {
  const p = q.one('SELECT * FROM people WHERE self_user_id = ?', user.id);
  if (p) return p;
  q.run('INSERT INTO people (uuid, name, palette, self_user_id) VALUES (?, ?, ?, ?)', uuid(), user.name, user.id % PALETTES, user.id);
  return q.one('SELECT * FROM people WHERE self_user_id = ?', user.id);
}

export const removeIfUnused = (personId) =>
  q.run('DELETE FROM people WHERE id = ? AND self_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM members WHERE person_id = ?)', personId, personId).changes > 0;

/** Retire quelqu'un du cercle. Le plus ancien restant devient responsable. Renvoie true si le profil a disparu. */
export function leavePerson(personId, userId) {
  return tx(() => {
    q.run('DELETE FROM members WHERE person_id = ? AND user_id = ?', personId, userId);
    q.run('DELETE FROM invites WHERE person_id = ? AND author_id = ?', personId, userId);
    q.run('DELETE FROM guest_links WHERE person_id = ? AND author_id = ?', personId, userId);
    q.run('DELETE FROM public_wish_links WHERE person_id = ? AND author_id = ?', personId, userId);
    // Ses parts dans les cadeaux communs, et toutes celles d'un cadeau commun dont il ou elle s'occupait.
    q.run("DELETE FROM gift_shares WHERE idea IN (SELECT uuid FROM ideas WHERE person_id = ? AND status = 'reserved') AND (user_id = ? OR idea IN (SELECT uuid FROM ideas WHERE holder_id = ?))", personId, userId, userId);
    // Ce qu'il ou elle comptait offrir redevient disponible pour les autres.
    q.run("UPDATE ideas SET status = 'kept', holder_id = NULL, event = NULL, progress = 'chosen', paid = NULL, shared = 0, card = NULL WHERE person_id = ? AND holder_id = ? AND status = 'reserved'", personId, userId);
    // Les idées secrètes qu'on lui avait confiées : à confier de nouveau si elle revient.
    q.run('DELETE FROM idea_viewers WHERE user_id = ? AND idea IN (SELECT uuid FROM ideas WHERE person_id = ?)', userId, personId);
    if (removeIfUnused(personId)) return true;
    if (!q.one("SELECT 1 FROM members WHERE person_id = ? AND role = 'owner'", personId)) {
      q.run("UPDATE members SET role = 'owner' WHERE person_id = ? AND user_id = (SELECT user_id FROM members WHERE person_id = ? ORDER BY created_at, user_id LIMIT 1)", personId, personId);
    }
    return false;
  });
}

/** Réunit deux profils de la même personne : tout ce que contient `from` passe dans `into`. */
export function merge(from, into) {
  for (const table of ['members', 'group_people', 'interests', 'custom_topics', 'answers', 'belongings', 'notes', 'ideas', 'invites', 'guest_links', 'photos', 'idea_comments', 'custom_events', 'public_wish_links', 'person_budgets']) {
    q.run(`UPDATE OR IGNORE ${table} SET person_id = ? WHERE person_id = ?`, into, from);
  }
  q.run(
    `UPDATE people SET
       birthday = COALESCE(birthday, (SELECT birthday FROM people WHERE id = ?)),
       birth_year = COALESCE(birth_year, (SELECT birth_year FROM people WHERE id = ?)),
       specs_self = COALESCE(NULLIF(specs_self, ''), (SELECT specs_self FROM people WHERE id = ?)),
       specs_others = COALESCE(NULLIF(specs_others, ''), (SELECT specs_others FROM people WHERE id = ?))
     WHERE id = ?`,
    from, from, from, from, into
  );
  q.run('DELETE FROM people WHERE id = ?', from);
}

/** Fusionne deux fiches en double côté donneurs (fromUuid -> intoUuid). */
export function mergeProfiles(user, fromUuid, intoUuid) {
  if (fromUuid === intoUuid) throw new HttpError(400, 'Choisis deux fiches différentes.');
  const src = q.one('SELECT p.*, m.role FROM people p JOIN members m ON m.person_id = p.id WHERE p.uuid = ? AND m.user_id = ?', String(fromUuid), user.id);
  const dst = q.one('SELECT p.*, m.role FROM people p JOIN members m ON m.person_id = p.id WHERE p.uuid = ? AND m.user_id = ?', String(intoUuid), user.id);
  if (!src || !dst) throw new HttpError(404, 'Fiche introuvable.');
  if (src.self_user_id && dst.self_user_id) throw new HttpError(409, 'Ces deux fiches sont chacune reliées à un compte.');
  tx(() => {
    const keepSelf = src.self_user_id || dst.self_user_id || null;
    if (src.self_user_id) q.run('UPDATE people SET self_user_id = NULL WHERE id = ?', src.id);
    merge(src.id, dst.id);
    if (keepSelf) {
      q.run('UPDATE people SET self_user_id = ? WHERE id = ?', keepSelf, dst.id);
      if (q.one('SELECT 1 FROM members WHERE person_id = ? AND user_id = ?', dst.id, keepSelf)) leavePerson(dst.id, keepSelf);
    }
  });
  return dst.uuid;
}
