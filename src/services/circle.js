// Qui partage un profil : création, invitations, rattachement d'un compte, départs.
import { q, tx, uuid, now } from '../db/index.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { HttpError, cleanText } from '../lib/util.js';
import { getSetting } from './settings.js';
import { inverseRelation, syncPersonGroups, transferOwnedGroups } from './groups.js';

const PALETTES = 8;
const INVITE_TTL = 14 * 24 * 3600_000;
const GUEST_TTL = 30 * 24 * 3600_000;

export function createPerson(userId, { name, relation, birthday, birthYear = null }) {
  const id = uuid();
  tx(() => {
    // Chaque nouvelle personne reçoit un papier différent des précédentes, tant qu'il en reste.
    const n = q.one('SELECT COUNT(*) AS n FROM members WHERE user_id = ?', userId).n;
    const r = q.run('INSERT INTO people (uuid, name, palette, birthday, birth_year) VALUES (?, ?, ?, ?, ?)', id, name, n % PALETTES, birthday, birthYear);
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
    q.run('DELETE FROM guest_links WHERE person_id = ? AND author_id = ?', personId, userId);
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

/** Supprime un compte et ce qu'il a écrit ; les profils qu'il partageait restent à ses proches. */
export function deleteUser(userId) {
  tx(() => {
    transferOwnedGroups(userId);
    for (const m of q.all('SELECT person_id FROM members WHERE user_id = ?', userId)) leavePerson(m.person_id, userId);
    const self = q.one('SELECT id FROM people WHERE self_user_id = ?', userId);
    q.run('DELETE FROM users WHERE id = ?', userId);
    if (self) removeIfUnused(self.id);
  });
}

// ---------------------------------------------------------------- invitations

/** Crée un lien (14 jours). Un nouveau lien du même type remplace le précédent de la même personne. */
export function createInvite(personId, authorId, kind, { shareSelf = false } = {}) {
  const token = randomToken(24);
  const id = uuid();
  const expiresAt = now(INVITE_TTL);
  const share = kind === 'claim' && shareSelf ? 1 : 0;
  tx(() => {
    q.run('DELETE FROM invites WHERE person_id = ? AND author_id = ? AND kind = ?', personId, authorId, kind);
    q.run('INSERT INTO invites (uuid, token_hash, person_id, kind, author_id, share_self, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, sha256(token), personId, kind, authorId, share, expiresAt);
  });
  return { id, kind, shareSelf: !!share, path: `#/invite/${token}`, expiresAt };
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

/** Lien pour répondre sans compte (30 jours). Un nouveau lien remplace le précédent de la même personne. */
/** Un module coupé par l'administration ferme aussi les liens déjà envoyés ; ils remarchent s'il est rouvert. */
function requireModule(key, message) {
  if (!getSetting(key)) throw new HttpError(403, message);
}
const guestOpen = () => requireModule('enableGuestLinks', 'Les réponses sans compte sont désactivées sur cette instance.');
const wishlistOpen = () => requireModule('enablePublicWishlists', 'Les listes d’envies publiques sont désactivées sur cette instance.');

export function createGuestLink(personId, authorId) {
  guestOpen();
  const token = randomToken(24);
  q.run(
    `INSERT INTO guest_links (token_hash, person_id, author_id, expires_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (person_id, author_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, used_at = NULL, created_at = datetime('now')`,
    sha256(token), personId, authorId, now(GUEST_TTL)
  );
  return `#/reply/${token}`;
}

/** Retrouve un lien sans compte : la personne, vue comme par elle-même, et le compte qui a créé le lien. */
export function findGuest(token) {
  guestOpen();
  const t = cleanText(token, 100);
  const g =
    t &&
    q.one(
      `SELECT g.token_hash, g.person_id, g.author_id FROM guest_links g JOIN people p ON p.id = g.person_id JOIN users u ON u.id = g.author_id
       JOIN members m ON m.person_id = g.person_id AND m.user_id = g.author_id
       WHERE g.token_hash = ? AND g.expires_at > ? AND p.self_user_id IS NULL AND u.disabled = 0`,
      sha256(t),
      now()
    );
  if (!g) throw new HttpError(404, 'Ce lien n’est plus valable. Demande-en un nouveau à la personne qui te l’a envoyé.');
  return {
    hash: g.token_hash,
    author: q.one('SELECT * FROM users WHERE id = ?', g.author_id),
    person: { ...q.one('SELECT * FROM people WHERE id = ?', g.person_id), as: 'self', source: 'self', relation: null, role: 'self' },
  };
}

/** Réunit deux profils de la même personne : tout ce que contient `from` passe dans `into`. */
function merge(from, into) {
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
    if (keepSelf) q.run('UPDATE people SET self_user_id = ? WHERE id = ?', keepSelf, dst.id);
  });
  return dst.uuid;
}

// ---------------------------------------------------------------- lien de liste publique (lecture seule + réservation anonyme)

export function createPublicWishLink(personId, authorId) {
  wishlistOpen();
  const token = randomToken(24);
  q.run(
    `INSERT INTO public_wish_links (token_hash, person_id, author_id, expires_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (person_id, author_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = datetime('now')`,
    sha256(token), personId, authorId, now(90 * 24 * 3600_000)
  );
  return `#/wishlist/${token}`;
}

export function findPublicWishLink(token) {
  wishlistOpen();
  const t = cleanText(token, 100);
  const row = t && q.one(
    `SELECT l.token_hash, l.person_id, p.name AS person_name, u.name AS author_name
     FROM public_wish_links l
     JOIN people p ON p.id = l.person_id
     JOIN users u ON u.id = l.author_id
     WHERE l.token_hash = ? AND l.expires_at > ? AND u.disabled = 0`,
    sha256(t), now()
  );
  if (!row) throw new HttpError(404, 'Ce lien de liste n’est plus valable.');
  return row;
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
    q.run('DELETE FROM members WHERE person_id = ? AND user_id = ?', i.person_id, user.id);
    if (i.share_self) {
      const author = q.one('SELECT * FROM users WHERE id = ?', i.author_id);
      if (author && author.id !== user.id) {
        const authorSelf = ensureSelf(author);
        const authorRel = q.one('SELECT relation FROM members WHERE person_id = ? AND user_id = ?', i.person_id, author.id)?.relation || 'autre';
        q.run('INSERT OR IGNORE INTO members (person_id, user_id, relation) VALUES (?, ?, ?)', authorSelf.id, user.id, inverseRelation(authorRel));
      }
    }
    syncPersonGroups(i.person_id);
    q.run("DELETE FROM invites WHERE person_id = ? AND kind = 'claim'", i.person_id);
    // Elle a son compte : les liens pour répondre sans compte n'ont plus lieu d'être.
    q.run('DELETE FROM guest_links WHERE person_id = ?', i.person_id);
  });
  return i.person_uuid;
}
