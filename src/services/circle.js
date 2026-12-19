// Qui partage un profil : création, invitations, rattachement d'un compte, départs.
import { q, tx, uuid, now } from '../db/index.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { HttpError, cleanText } from '../lib/util.js';

const PALETTES = 8;
const INVITE_TTL = 14 * 24 * 3600_000;

export function createPerson(userId, { name, relation, birthday }) {
  const id = uuid();
  tx(() => {
    // Chaque nouvelle personne reçoit un papier différent des précédentes, tant qu'il en reste.
    const n = q.one('SELECT COUNT(*) AS n FROM members WHERE user_id = ?', userId).n;
    const r = q.run('INSERT INTO people (uuid, name, palette, birthday) VALUES (?, ?, ?, ?)', id, name, n % PALETTES, birthday);
    q.run("INSERT INTO members (person_id, user_id, relation, role) VALUES (?, ?, ?, 'owner')", r.lastInsertRowid, userId, relation);
  });
  return id;
}

/** Le profil que chaque compte remplit pour lui-même. */
export function ensureSelf(user) {
  const p = q.one('SELECT * FROM people WHERE self_user_id = ?', user.id);
  if (p) return p;
  q.run('INSERT INTO people (uuid, name, palette, self_user_id) VALUES (?, ?, ?, ?)', uuid(), user.name, user.id % PALETTES, user.id);
  return q.one('SELECT * FROM people WHERE self_user_id = ?', user.id);
}

const removeIfUnused = (personId) =>
  q.run('DELETE FROM people WHERE id = ? AND self_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM members WHERE person_id = ?)', personId, personId).changes > 0;

/** Retire quelqu'un du cercle. Le plus ancien restant devient responsable. Renvoie true si le profil a disparu. */
export function leavePerson(personId, userId) {
  return tx(() => {
    q.run('DELETE FROM members WHERE person_id = ? AND user_id = ?', personId, userId);
    q.run('DELETE FROM invites WHERE person_id = ? AND author_id = ?', personId, userId);
    // Ce qu'il ou elle comptait offrir redevient disponible pour les autres.
    q.run("UPDATE ideas SET status = 'kept', holder_id = NULL WHERE person_id = ? AND holder_id = ? AND status = 'reserved'", personId, userId);
    if (removeIfUnused(personId)) return true;
    if (!q.one("SELECT 1 FROM members WHERE person_id = ? AND role = 'owner'", personId)) {
      q.run("UPDATE members SET role = 'owner' WHERE person_id = ? AND user_id = (SELECT user_id FROM members WHERE person_id = ? ORDER BY created_at, user_id LIMIT 1)", personId, personId);
    }
    return false;
  });
}

/** Supprime un compte et ce qu'il a écrit ; les profils qu'il partageait restent à ses proches. */
export function deleteUser(userId) {
  tx(() => {
    for (const m of q.all('SELECT person_id FROM members WHERE user_id = ?', userId)) leavePerson(m.person_id, userId);
    const self = q.one('SELECT id FROM people WHERE self_user_id = ?', userId);
    q.run('DELETE FROM users WHERE id = ?', userId);
    if (self) removeIfUnused(self.id);
  });
}

// ---------------------------------------------------------------- invitations

/** Crée un lien (14 jours). Un nouveau lien du même type remplace le précédent de la même personne. */
export function createInvite(personId, authorId, kind) {
  const token = randomToken(24);
  const id = uuid();
  const expiresAt = now(INVITE_TTL);
  tx(() => {
    q.run('DELETE FROM invites WHERE person_id = ? AND author_id = ? AND kind = ?', personId, authorId, kind);
    q.run('INSERT INTO invites (uuid, token_hash, person_id, kind, author_id, expires_at) VALUES (?, ?, ?, ?, ?, ?)', id, sha256(token), personId, kind, authorId, expiresAt);
  });
  return { id, kind, path: `#/invitation/${token}`, expiresAt };
}

export function findInvite(token) {
  const t = cleanText(token, 100);
  const i =
    t &&
    q.one(
      `SELECT i.*, p.uuid AS person_uuid, p.name AS person_name, p.self_user_id, u.name AS author_name FROM invites i
       JOIN people p ON p.id = i.person_id JOIN users u ON u.id = i.author_id WHERE i.token_hash = ? AND i.expires_at > ? AND u.disabled = 0`,
      sha256(t),
      now()
    );
  if (!i || (i.kind === 'claim' && i.self_user_id)) throw new HttpError(404, 'Cette invitation n’est plus valable. Demande un nouveau lien à la personne qui te l’a envoyé.');
  return i;
}

/** Réunit deux profils de la même personne : tout ce que contient `from` passe dans `into`. */
function merge(from, into) {
  for (const table of ['members', 'interests', 'custom_topics', 'answers', 'belongings', 'notes', 'ideas', 'invites']) q.run(`UPDATE OR IGNORE ${table} SET person_id = ? WHERE person_id = ?`, into, from);
  q.run('UPDATE people SET birthday = COALESCE(birthday, (SELECT birthday FROM people WHERE id = ?)) WHERE id = ?', from, into);
  q.run('DELETE FROM people WHERE id = ?', from);
}

export function acceptInvite(token, user, relation) {
  const i = findInvite(token);
  const member = q.one('SELECT 1 FROM members WHERE person_id = ? AND user_id = ?', i.person_id, user.id);
  if (i.kind === 'contribute') {
    // Se rejoindre soi-même en tant que proche révélerait les surprises.
    if (i.self_user_id === user.id) throw new HttpError(409, 'C’est ton propre profil : ce lien est pour tes proches.');
    if (!member) q.run('INSERT INTO members (person_id, user_id, relation) VALUES (?, ?, ?)', i.person_id, user.id, relation);
    return i.person_uuid;
  }
  if (member) throw new HttpError(409, `Tu complètes déjà le profil de ${i.person_name}. Ce lien est pour ${i.person_name} : envoie-le-lui.`);
  tx(() => {
    const mine = q.one('SELECT id FROM people WHERE self_user_id = ?', user.id);
    if (mine) {
      q.run('UPDATE people SET self_user_id = NULL WHERE id = ?', mine.id);
      merge(mine.id, i.person_id);
    }
    q.run('UPDATE people SET self_user_id = ? WHERE id = ?', user.id, i.person_id);
    q.run("DELETE FROM invites WHERE person_id = ? AND kind = 'claim'", i.person_id);
  });
  return i.person_uuid;
}
