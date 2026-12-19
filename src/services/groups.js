// Groupes partagés (ex. « Famille ») : l'administrateur réunit des fiches, chacun accepte via une bannière
// sur l'accueil et retrouve automatiquement toutes les autres fiches du groupe (jamais la sienne).
import { q, tx, uuid } from '../db/index.js';
import { HttpError, cleanText, norm } from '../lib/util.js';
import { access } from './people.js';
import { ensureSelf, leavePerson, mergeProfiles } from './circle.js';

const FAMILY = new Set(['conjoint', 'enfant', 'parent', 'fratrie', 'petit-enfant', 'grand-parent', 'famille']);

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

/**
 * Déduit le lien de parenté du point de vue d'un membre U envers une fiche T,
 * à partir des liens que l'administrateur O a notés pour U (`rU`) et pour T (`rT`).
 */
export function deduceRelation(rU, rT) {
  if (rU === 'conjoint') {
    if (rT === 'enfant' || rT === 'petit-enfant') return rT;
    if (FAMILY.has(rT)) return 'famille';
    if (rT === 'ami' || rT === 'collegue') return rT;
    return 'autre';
  }
  if (rU === 'enfant') {
    if (rT === 'conjoint') return 'parent';
    if (rT === 'enfant') return 'fratrie';
    if (rT === 'parent') return 'grand-parent';
    if (FAMILY.has(rT)) return 'famille';
    if (rT === 'ami') return 'ami';
    return 'autre';
  }
  if (rU === 'parent') {
    if (rT === 'enfant') return 'petit-enfant';
    if (rT === 'fratrie') return 'enfant';
    if (FAMILY.has(rT)) return 'famille';
    return 'autre';
  }
  if (rU === 'fratrie') {
    if (rT === 'fratrie' || rT === 'parent' || rT === 'grand-parent') return rT;
    if (FAMILY.has(rT)) return 'famille';
    return 'autre';
  }
  if (FAMILY.has(rU) && FAMILY.has(rT)) return 'famille';
  if (rU === 'ami' && rT === 'ami') return 'ami';
  if (rU === 'collegue' && rT === 'collegue') return 'collegue';
  if (FAMILY.has(rU) || FAMILY.has(rT)) return 'famille';
  return 'autre';
}

const validGroupName = (v) => {
  const name = cleanText(v, 50);
  if (name.length < 2) throw new HttpError(400, 'Donne un nom au groupe (par exemple « Famille »).');
  return name;
};

const sharedElsewhere = (personId, userId, exceptGroupId) =>
  !!q.one(
    `SELECT 1 FROM group_people gp
     JOIN group_members gm ON gm.group_id = gp.group_id
     WHERE gp.person_id = ? AND gm.user_id = ? AND gm.status = 'joined' AND gp.group_id <> ?`,
    personId,
    userId,
    exceptGroupId
  );

function revokeIfGroupOnly(personId, userId, exceptGroupId) {
  const m = q.one('SELECT role FROM members WHERE person_id = ? AND user_id = ?', personId, userId);
  if (m && m.role !== 'owner' && !sharedElsewhere(personId, userId, exceptGroupId)) {
    leavePerson(personId, userId);
  }
}

/**
 * Met à jour les invitations en attente et les accès `members` pour tous les membres actifs du groupe.
 * Règle d'or : personne n'est jamais ajouté comme donneur sur sa propre fiche (`self_user_id === userId`).
 */
export function syncGroup(groupId) {
  const group = q.one('SELECT * FROM groups WHERE id = ?', groupId);
  if (!group) return;
  q.run(
    `INSERT INTO group_members (group_id, user_id, status, joined_at) VALUES (?, ?, 'joined', datetime('now'))
     ON CONFLICT (group_id, user_id) DO UPDATE SET status = 'joined', joined_at = COALESCE(group_members.joined_at, datetime('now'))`,
    group.id,
    group.owner_id
  );
  const cards = q.all(
    `SELECT p.*, m.relation AS owner_relation
     FROM group_people gp
     JOIN people p ON p.id = gp.person_id
     LEFT JOIN members m ON m.person_id = p.id AND m.user_id = ?
     WHERE gp.group_id = ?
     ORDER BY gp.added_at, p.id`,
    group.owner_id,
    group.id
  );
  for (const c of cards) {
    if (c.self_user_id && c.self_user_id !== group.owner_id) {
      q.run("INSERT OR IGNORE INTO group_members (group_id, user_id, status) VALUES (?, ?, 'pending')", group.id, c.self_user_id);
    }
  }
  const joined = q.all("SELECT user_id FROM group_members WHERE group_id = ? AND status = 'joined'", group.id).map((r) => r.user_id);
  const cardBySelf = new Map(cards.filter((c) => c.self_user_id).map((c) => [c.self_user_id, c]));
  for (const userId of joined) {
    const viewerCard = cardBySelf.get(userId);
    const rU = viewerCard?.owner_relation || 'autre';
    for (const target of cards) {
      if (target.self_user_id === userId) continue;
      const rel =
        userId === group.owner_id
          ? target.owner_relation || 'famille'
          : target.self_user_id === group.owner_id
            ? inverseRelation(rU)
            : deduceRelation(rU, target.owner_relation || 'autre');
      q.run("INSERT OR IGNORE INTO members (person_id, user_id, relation, role) VALUES (?, ?, ?, 'contributor')", target.id, userId, rel);
    }
  }
}

/** Quand une fiche vient d'être réclamée par un compte, synchronise les groupes auxquels elle appartient. */
export function syncPersonGroups(personId) {
  for (const r of q.all('SELECT group_id FROM group_people WHERE person_id = ?', personId)) {
    syncGroup(r.group_id);
  }
}

/** Si l'administrateur supprime son compte, confie ses groupes au plus ancien membre actif restant. */
export function transferOwnedGroups(userId) {
  for (const g of q.all('SELECT id FROM groups WHERE owner_id = ?', userId)) {
    const next = q.one("SELECT user_id FROM group_members WHERE group_id = ? AND user_id <> ? AND status = 'joined' ORDER BY joined_at, user_id LIMIT 1", g.id, userId);
    if (next) q.run('UPDATE groups SET owner_id = ? WHERE id = ?', next.user_id, g.id);
  }
}

function publicGroup(group, userId) {
  const owner = q.one('SELECT name FROM users WHERE id = ?', group.owner_id);
  const statuses = new Map(q.all('SELECT user_id, status FROM group_members WHERE group_id = ?', group.id).map((r) => [r.user_id, r.status]));
  const people = q
    .all(
      `SELECT p.uuid, p.name, p.palette, p.self_user_id
       FROM group_people gp
       JOIN people p ON p.id = gp.person_id
       WHERE gp.group_id = ?
       ORDER BY gp.added_at, p.id`,
      group.id
    )
    .map((p) => ({
      id: p.uuid,
      name: p.name,
      palette: p.palette,
      claimed: !!p.self_user_id,
      isMe: p.self_user_id === userId,
      memberStatus: p.self_user_id === group.owner_id ? 'joined' : p.self_user_id ? statuses.get(p.self_user_id) || 'pending' : null,
    }));
  return {
    id: group.uuid,
    name: group.name,
    isOwner: group.owner_id === userId,
    ownerName: owner?.name || '',
    people,
  };
}

/** Les groupes dont le compte est administrateur ou membre actif. */
export function listGroups(user) {
  const rows = q.all(
    `SELECT DISTINCT g.*
     FROM groups g
     LEFT JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
     WHERE g.owner_id = ? OR gm.status = 'joined'
     ORDER BY g.created_at, g.id`,
    user.id,
    user.id
  );
  return rows.map((g) => publicGroup(g, user.id));
}

/** Bannières d'invitation sur l'accueil, avec détection automatique des éventuels doublons locaux. */
export function pendingGroupInvites(user) {
  const rows = q.all(
    `SELECT DISTINCT g.*, u.name AS owner_name
     FROM group_members gm
     JOIN groups g ON g.id = gm.group_id
     JOIN users u ON u.id = g.owner_id
     JOIN group_people gp_me ON gp_me.group_id = g.id
     JOIN people p_me ON p_me.id = gp_me.person_id AND p_me.self_user_id = ?
     WHERE gm.user_id = ? AND gm.status = 'pending' AND g.owner_id <> ? AND u.disabled = 0
     ORDER BY gm.created_at DESC, g.id DESC`,
    user.id,
    user.id,
    user.id
  );
  if (!rows.length) return [];
  const localCards = q.all(
    `SELECT p.id, p.uuid, p.name, p.self_user_id, m.role
     FROM members m
     JOIN people p ON p.id = m.person_id
     WHERE m.user_id = ?`,
    user.id
  );
  const localIds = new Set(localCards.map((c) => c.id));
  return rows.map((g) => {
    const cards = q.all(
      `SELECT p.id, p.uuid, p.name, p.self_user_id
       FROM group_people gp
       JOIN people p ON p.id = gp.person_id
       WHERE gp.group_id = ?
       ORDER BY gp.added_at, p.id`,
      g.id
    );
    const inGroupIds = new Set(cards.map((c) => c.id));
    const others = cards.filter((c) => c.self_user_id !== user.id);
    const usedLocal = new Set();
    const duplicates = [];
    for (const gp of others) {
      if (localIds.has(gp.id)) continue;
      const targetName = norm(gp.name);
      const dup = localCards.find(
        (lp) =>
          !usedLocal.has(lp.id) &&
          !inGroupIds.has(lp.id) &&
          lp.role === 'owner' &&
          !(lp.self_user_id && gp.self_user_id) &&
          norm(lp.name) === targetName
      );
      if (dup) {
        usedLocal.add(dup.id);
        duplicates.push({ fromId: dup.uuid, fromName: dup.name, intoId: gp.uuid, intoName: gp.name });
      }
    }
    return {
      id: g.uuid,
      name: g.name,
      from: g.owner_name,
      people: others.map((c) => c.name),
      duplicates,
    };
  });
}

function requireAdminGroup(user, groupUuid) {
  const g = q.one('SELECT * FROM groups WHERE uuid = ?', String(groupUuid));
  if (!g) throw new HttpError(404, 'Groupe introuvable.');
  if (g.owner_id !== user.id) throw new HttpError(403, 'Seul l’administrateur du groupe peut modifier ses membres ou ses réglages.');
  return g;
}

export function createGroup(user, { name, personIds = [], includeSelf = true }) {
  const cleanName = validGroupName(name);
  if (q.one('SELECT COUNT(*) AS n FROM groups WHERE owner_id = ?', user.id).n >= 30) {
    throw new HttpError(400, 'Trente groupes au maximum.');
  }
  const ids = Array.isArray(personIds) ? [...new Set(personIds.map(String))].slice(0, 200) : [];
  const groupId = tx(() => {
    const r = q.run('INSERT INTO groups (uuid, name, owner_id) VALUES (?, ?, ?)', uuid(), cleanName, user.id);
    const gid = r.lastInsertRowid;
    q.run("INSERT INTO group_members (group_id, user_id, status, joined_at) VALUES (?, ?, 'joined', datetime('now'))", gid, user.id);
    if (includeSelf !== false) {
      const self = ensureSelf(user);
      q.run('INSERT OR IGNORE INTO group_people (group_id, person_id) VALUES (?, ?)', gid, self.id);
    }
    for (const pid of ids) {
      const p = access(user.id, pid);
      q.run('INSERT OR IGNORE INTO group_people (group_id, person_id) VALUES (?, ?)', gid, p.id);
    }
    syncGroup(gid);
    return gid;
  });
  return publicGroup(q.one('SELECT * FROM groups WHERE id = ?', groupId), user.id);
}

export function renameGroup(user, groupUuid, name) {
  const g = requireAdminGroup(user, groupUuid);
  const cleanName = validGroupName(name);
  q.run('UPDATE groups SET name = ? WHERE id = ?', cleanName, g.id);
  return publicGroup(q.one('SELECT * FROM groups WHERE id = ?', g.id), user.id);
}

export function addPersonToGroup(user, groupUuid, personUuid) {
  const g = requireAdminGroup(user, groupUuid);
  const p = access(user.id, personUuid);
  tx(() => {
    q.run('INSERT OR IGNORE INTO group_people (group_id, person_id) VALUES (?, ?)', g.id, p.id);
    if (p.self_user_id && p.self_user_id !== g.owner_id) {
      q.run(
        `INSERT INTO group_members (group_id, user_id, status) VALUES (?, ?, 'pending')
         ON CONFLICT (group_id, user_id) DO UPDATE SET status = CASE WHEN group_members.status = 'declined' THEN 'pending' ELSE group_members.status END`,
        g.id,
        p.self_user_id
      );
    }
    syncGroup(g.id);
  });
  return publicGroup(g, user.id);
}

export function removePersonFromGroup(user, groupUuid, personUuid) {
  const g = requireAdminGroup(user, groupUuid);
  const p = q.one(
    `SELECT p.* FROM group_people gp JOIN people p ON p.id = gp.person_id WHERE gp.group_id = ? AND p.uuid = ?`,
    g.id,
    String(personUuid)
  );
  if (!p) throw new HttpError(404, 'Cette fiche ne fait pas partie du groupe.');
  tx(() => {
    const otherCards = q.all('SELECT person_id FROM group_people WHERE group_id = ? AND person_id <> ?', g.id, p.id).map((r) => r.person_id);
    const joinedUsers = q.all("SELECT user_id FROM group_members WHERE group_id = ? AND status = 'joined'", g.id).map((r) => r.user_id);
    q.run('DELETE FROM group_people WHERE group_id = ? AND person_id = ?', g.id, p.id);
    if (p.self_user_id && p.self_user_id !== g.owner_id) {
      q.run('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', g.id, p.self_user_id);
      for (const otherId of otherCards) revokeIfGroupOnly(otherId, p.self_user_id, g.id);
    }
    for (const uid of joinedUsers) {
      if (uid !== g.owner_id && uid !== p.self_user_id) revokeIfGroupOnly(p.id, uid, g.id);
    }
  });
  return publicGroup(g, user.id);
}

export function joinGroup(user, groupUuid, { merges = [] } = {}) {
  const g = q.one('SELECT * FROM groups WHERE uuid = ?', String(groupUuid));
  const gm =
    g &&
    q.one(
      `SELECT gm.status FROM group_members gm
       JOIN group_people gp ON gp.group_id = gm.group_id
       JOIN people p ON p.id = gp.person_id AND p.self_user_id = gm.user_id
       WHERE gm.group_id = ? AND gm.user_id = ?`,
      g.id,
      user.id
    );
  if (!gm || gm.status === 'declined') throw new HttpError(404, 'Invitation de groupe introuvable.');
  tx(() => {
    q.run("UPDATE group_members SET status = 'joined', joined_at = COALESCE(joined_at, datetime('now')) WHERE group_id = ? AND user_id = ?", g.id, user.id);
    syncGroup(g.id);
    const validTargets = new Set(
      q.all('SELECT p.uuid FROM group_people gp JOIN people p ON p.id = gp.person_id WHERE gp.group_id = ?', g.id).map((r) => r.uuid)
    );
    const list = Array.isArray(merges) ? merges.slice(0, 50) : [];
    for (const m of list) {
      const fromId = String(m?.fromId || '');
      const intoId = String(m?.intoId || '');
      if (fromId && intoId && validTargets.has(intoId)) {
        mergeProfiles(user, fromId, intoId);
      }
    }
  });
  return publicGroup(g, user.id);
}

export function declineGroup(user, groupUuid) {
  const g = q.one('SELECT * FROM groups WHERE uuid = ?', String(groupUuid));
  const r = g && q.run("UPDATE group_members SET status = 'declined' WHERE group_id = ? AND user_id = ? AND status = 'pending'", g.id, user.id);
  if (!r?.changes) throw new HttpError(404, 'Invitation de groupe introuvable.');
}

export function leaveGroup(user, groupUuid) {
  const g = q.one('SELECT * FROM groups WHERE uuid = ?', String(groupUuid));
  if (!g) throw new HttpError(404, 'Groupe introuvable.');
  if (g.owner_id === user.id) throw new HttpError(400, 'Tu administres ce groupe : supprime-le si tu veux y mettre fin.');
  const gm = q.one("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ? AND status = 'joined'", g.id, user.id);
  if (!gm) throw new HttpError(404, 'Tu ne fais pas partie de ce groupe.');
  tx(() => {
    const cards = q.all('SELECT person_id FROM group_people WHERE group_id = ?', g.id).map((r) => r.person_id);
    q.run('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', g.id, user.id);
    for (const pid of cards) revokeIfGroupOnly(pid, user.id, g.id);
  });
}

export function deleteGroup(user, groupUuid) {
  const g = requireAdminGroup(user, groupUuid);
  q.run('DELETE FROM groups WHERE id = ?', g.id);
}
