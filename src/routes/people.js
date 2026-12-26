// Routeur principal des fiches : accueil, personnes, goûts, cartes, objets possédés et montage des sous-routeurs.
import { Router } from 'express';
import { q, tx } from '../db/index.js';
import { HttpError, cleanText, clamp } from '../lib/util.js';
import { TOPICS } from '../data/taxonomy.js';
import { ITEM_BY_ID } from '../data/catalogue.js';
import { access, tastes, publicPerson, publicPeople, daysUntil } from '../services/people.js';
import { answerCard, undoCard } from '../services/cards.js';
import { createPerson, ensureSelf, leavePerson, mergeProfiles } from '../services/circle.js';
import { listGroups, pendingGroupInvites, addPersonToGroup } from '../services/groups.js';
import { photosByOwner, deletePhotosFor } from '../services/photos.js';
import { listCustomEvents } from '../services/events.js';
import { nextCards } from '../services/discover.js';
import { setTaste, editTaste, dropTaste, revalidateTaste, addCustom, addInterest, addBelonging, refineTopic } from '../services/learn.js';
import { ownWishes } from '../services/wishes.js';
import { inferLocally, readClues } from '../services/clues.js';
import { followUps, moveBirthday, weeklyQuestion } from '../services/gifts.js';
import { withPerson, giver, validName, validRelation, validBirthday, validBirthYear, aiLimit } from './people-helpers.js';
import { router as notesRoutes } from './notes.js';
import { router as ideasRoutes } from './ideas.js';
import { router as boardRoutes } from './board.js';
import { router as searchRoutes } from './search.js';
import { router as invitesRoutes } from './invites.js';

export const router = Router();
const LEVELS = [-1, 1, 2];

withPerson(router);

// ---------------------------------------------------------------- accueil

router.get('/home', (req, res) => {
  const rows = q.all('SELECT p.*, m.relation, m.role, m.pinned FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? ORDER BY m.pinned DESC, p.created_at', req.user.id);
  const people = publicPeople(rows, req.user.id);
  const me = { ...ensureSelf(req.user), as: 'self', source: 'self' };
  const followed = !!q.one('SELECT 1 FROM members WHERE person_id = ?', me.id);
  res.json({
    people,
    self: { ...publicPerson(me), followed, wishes: ownWishes(me) },
    groups: listGroups(req.user),
    groupInvites: pendingGroupInvites(req.user),
    christmasIn: daysUntil('12-25'),
    customEvents: listCustomEvents(req.user),
    asks: followUps(req.user),
    question: weeklyQuestion(req.user),
  });
});

router.post('/people', (req, res) => {
  if (q.one('SELECT COUNT(*) AS n FROM members WHERE user_id = ?', req.user.id).n >= 200) throw new HttpError(400, 'Deux cents profils au maximum.');
  const interests = (Array.isArray(req.body.interests) ? req.body.interests : []).slice(0, 40);
  const groupIds = (Array.isArray(req.body.groupIds) ? [...new Set(req.body.groupIds.map(String))] : []).slice(0, 30);
  const p = tx(() => {
    const id = createPerson(req.user.id, { name: validName(req.body.name), relation: validRelation(req.body.relation), birthday: validBirthday(req.body.birthday), birthYear: validBirthYear(req.body.birthYear) });
    const created = access(req.user.id, id);
    interests.forEach((i) => addInterest(created, req.user.id, i?.label, i?.level === 2 ? 2 : 1));
    groupIds.forEach((gid) => addPersonToGroup(req.user, gid, id));
    return created;
  });
  res.status(201).json({ person: publicPerson(p) });
});

// ---------------------------------------------------------------- une personne

function detail(req) {
  const p = access(req.user.id, req.person.uuid);
  const circle = q.all('SELECT u.uuid, u.name, m.role, m.user_id FROM members m JOIN users u ON u.id = m.user_id WHERE m.person_id = ? ORDER BY m.created_at', p.id);
  const groups = listGroups(req.user).map((g) => ({
    id: g.id,
    name: g.name,
    isOwner: g.isOwner,
    included: g.people.some((x) => x.id === p.uuid),
  }));
  return {
    person: publicPerson(p),
    circle: circle.map((m) => ({ id: m.uuid, name: m.name, owner: m.role === 'owner', me: m.user_id === req.user.id })),
    groups,
    canManage: p.as === 'self' || p.role === 'owner',
  };
}

router.get('/people/:id', (req, res) => res.json(detail(req)));

router.patch('/people/:id', (req, res) => {
  const { body: b, person: p } = req;
  tx(() => {
    if (b.name !== undefined) q.run('UPDATE people SET name = ? WHERE id = ?', validName(b.name), p.id);
    if (b.birthday !== undefined) {
      const birthday = validBirthday(b.birthday);
      if (birthday !== p.birthday) moveBirthday(p, birthday);
      q.run('UPDATE people SET birthday = ? WHERE id = ?', birthday, p.id);
    }
    if (b.palette !== undefined) q.run('UPDATE people SET palette = ? WHERE id = ?', clamp(Math.trunc(Number(b.palette)) || 0, 0, 7), p.id);
    if (b.birthYear !== undefined) q.run('UPDATE people SET birth_year = ? WHERE id = ?', validBirthYear(b.birthYear), p.id);
    if (b.specs !== undefined) {
      const col = p.as === 'self' ? 'specs_self' : 'specs_others';
      q.run(`UPDATE people SET ${col} = ? WHERE id = ?`, cleanText(b.specs, 1200) || null, p.id);
    }
    if (p.as === 'giver') {
      if (b.relation !== undefined) q.run('UPDATE members SET relation = ? WHERE person_id = ? AND user_id = ?', validRelation(b.relation), p.id, req.user.id);
      if (b.pinned !== undefined) q.run('UPDATE members SET pinned = ? WHERE person_id = ? AND user_id = ?', b.pinned ? 1 : 0, p.id, req.user.id);
      if (b.ageShift !== undefined) q.run('UPDATE people SET age_shift = ? WHERE id = ?', clamp(Math.trunc(Number(b.ageShift)) || 0, -4, 4), p.id);
    }
  });
  res.json(detail(req));
});

/** Fusionne une autre fiche en double (`sourceId`) dans celle-ci (`:id`). */
router.post('/people/:id/merge', giver, (req, res) => {
  const id = mergeProfiles(req.user, String(req.body.sourceId || ''), req.person.uuid);
  res.json({ id });
});

/** Quitte le profil ; il disparaît si plus personne ne s'en sert. */
router.delete('/people/:id', giver, (req, res) => res.json({ deleted: leavePerson(req.person.id, req.user.id) }));

router.delete('/people/:id/circle/:user', (req, res) => {
  const p = req.person;
  if (p.as !== 'self' && p.role !== 'owner') throw new HttpError(403, 'Seules la personne concernée et celle qui a créé le profil peuvent retirer quelqu’un.');
  const u = q.one('SELECT u.id FROM users u JOIN members m ON m.user_id = u.id WHERE u.uuid = ? AND m.person_id = ?', req.params.user, p.id);
  if (!u) throw new HttpError(404, 'Cette personne ne complète pas ce profil.');
  if (u.id === req.user.id) throw new HttpError(400, 'Pour toi, utilise « Quitter ce profil ».');
  leavePerson(p.id, u.id);
  res.json(detail(req));
});

// ---------------------------------------------------------------- goûts

function tastePayload(p) {
  const t = tastes(p);
  const items = q.all("SELECT key, source, nuance FROM answers WHERE person_id = ? AND value = 'want' ORDER BY source = 'self'", p.id).filter((a) => p.as === 'giver' || a.source === 'self');
  // Un goût « ça dépend » n'a pas de niveau : il se relit et se retire avec les « oui ».
  const label = ({ key }) => (key.startsWith('i:') ? ITEM_BY_ID.get(key.slice(2))?.title : t.has(key.slice(2)) ? null : TOPICS.get(key.slice(2))?.label);
  const wants = new Map(items.filter(label).map((a) => [a.key, { key: a.key, label: `${label(a)}${a.nuance === 'depends' ? ' (ça dépend)' : ''}`, source: a.source }]));
  return { tastes: [...t.values()].map(({ age, ...x }) => x), wants: [...wants.values()], person: publicPerson(p, t) };
}

router.get('/people/:id/tastes', (req, res) => res.json(tastePayload(req.person)));

router.put('/people/:id/tastes', (req, res) => {
  const p = req.person;
  const topic = String(req.body.topic || '');
  const level = req.body.level == null ? null : Number(req.body.level);
  const custom = topic.startsWith('c:') ? q.one('SELECT * FROM custom_topics WHERE uuid = ? AND person_id = ?', topic.slice(2), p.id) : null;
  if (!TOPICS.has(topic) && (!custom || (p.as === 'self' && custom.source !== 'self'))) throw new HttpError(404, 'Goût inconnu.');
  if (level !== null && !LEVELS.includes(level)) throw new HttpError(400, 'Réponse invalide.');
  if (level === null) dropTaste(p, topic);
  else {
    setTaste(p, req.user.id, topic, level);
    // Le « ça dépend » donné sur la carte ne vaut plus.
    q.run("DELETE FROM answers WHERE person_id = ? AND key = ? AND source = ? AND nuance = 'depends'", p.id, `t:${topic}`, p.source);
  }
  res.json(tastePayload(p));
});

/** Renomme un goût noté, ou le change de catégorie. */
router.patch('/people/:id/tastes', (req, res) => {
  const id = editTaste(req.person, req.user.id, String(req.body.topic || ''), String(req.body.parent || ''), req.body.label);
  res.json({ ...tastePayload(req.person), id });
});

/** Revalide un goût ancien (remet sa pondération temporelle à 100 %) ou le retire (keep: false). */
router.post('/people/:id/tastes/revalidate', (req, res) => {
  const keep = req.body.keep !== false;
  revalidateTaste(req.person, String(req.body.topic || ''), { keep });
  res.json(tastePayload(req.person));
});

router.post('/people/:id/tastes/custom', (req, res) => {
  const parent = String(req.body.parent || '');
  if (!TOPICS.has(parent)) throw new HttpError(404, 'Goût inconnu.');
  if (cleanText(req.body.label, 60).length < 2) throw new HttpError(400, 'Écris au moins deux lettres.');
  addCustom(req.person, req.user.id, parent, req.body.label, LEVELS.includes(req.body.level) ? req.body.level : 1);
  res.status(201).json(tastePayload(req.person));
});

/** Centres d'intérêt écrits librement, séparés par des virgules. */
router.post('/people/:id/tastes/quick', (req, res) => {
  const words = cleanText(req.body.label, 300).split(/[,;\n]/).slice(0, 10);
  const added = tx(() => words.map((w) => addInterest(req.person, req.user.id, w, req.body.level === 2 ? 2 : 1)).filter(Boolean));
  if (!added.length) throw new HttpError(400, 'Écris au moins deux lettres.');
  res.status(201).json({ ...tastePayload(req.person), added });
});

router.post('/people/:id/tastes/refine', async (req, res) => {
  const node = TOPICS.get(String(req.body.topic || ''));
  if (!node) throw new HttpError(404, 'Goût inconnu.');
  aiLimit(req);
  let labels;
  try {
    labels = await refineTopic(req.person, req.user, node);
  } catch (err) {
    console.error('[précisions]', err.message);
    throw new HttpError(502, 'Le moteur IA n’a pas répondu. Tu peux ajouter une précision à la main.');
  }
  if (!labels) throw new HttpError(409, 'Aucun moteur IA disponible pour le moment. Tu peux ajouter une précision à la main.');
  res.json({ labels });
});

// ---------------------------------------------------------------- cartes à trier

router.get('/people/:id/cards', (req, res) => {
  const exclude = String(req.query.exclude || '').split(',').slice(0, 40);
  res.json({ cards: nextCards(req.person, { exclude }) });
});

router.post('/people/:id/cards', (req, res) => {
  answerCard(req.person, req.user.id, req.body);
  res.json({ person: publicPerson(req.person) });
});

/** Annule la dernière réponse : la carte redevient une question. */
router.delete('/people/:id/cards', (req, res) => {
  undoCard(req.person, req.body);
  res.json({ person: publicPerson(req.person) });
});

// ---------------------------------------------------------------- ce qu'elle a déjà

const belongings = (p) => {
  const photos = photosByOwner(p, 'belonging');
  return q
    .all(`SELECT b.*, u.name AS author FROM belongings b JOIN users u ON u.id = b.author_id WHERE b.person_id = ?${p.as === 'self' ? " AND b.source = 'self'" : ''} ORDER BY b.created_at DESC, b.rowid DESC`, p.id)
    .map((b) => ({ id: b.uuid, label: b.label, author: b.author, bySelf: b.source === 'self', date: b.created_at, photos: photos.get(b.uuid) || [] }));
};

router.get('/people/:id/belongings', (req, res) => res.json({ belongings: belongings(req.person) }));
router.post('/people/:id/belongings', (req, res) => {
  if (cleanText(req.body.label, 120).length < 2) throw new HttpError(400, 'Écris le nom de l’objet.');
  const learned = tx(() => {
    if (!addBelonging(req.person, req.user.id, req.body.label)) throw new HttpError(409, 'Cet objet est déjà dans la liste.');
    return inferLocally(req.person, req.user.id, req.body.label);
  });
  res.status(201).json({ belongings: belongings(req.person), learned, person: publicPerson(req.person) });
});
router.delete('/people/:id/belongings/:item', (req, res) => {
  tx(() => {
    const r = q.run('DELETE FROM belongings WHERE uuid = ? AND person_id = ? AND source = ?', req.params.item, req.person.id, req.person.source);
    if (!r.changes) throw new HttpError(404, 'Objet introuvable, ou noté par la personne elle-même.');
    deletePhotosFor(req.person.id, 'belonging', req.params.item);
  });
  res.json({ belongings: belongings(req.person) });
});

// ---------------------------------------------------------------- ce que les ajouts révèlent

/** Lecture par l'IA des demandes, objets et intérêts en attente, demandée juste après un ajout. */
router.post('/people/:id/learn', async (req, res) => {
  aiLimit(req);
  let learned;
  try {
    learned = await readClues(req.person, req.user);
  } catch (err) {
    console.error('[indices]', err.message);
    throw new HttpError(502, 'L’ajout est enregistré. Le moteur IA le lira la prochaine fois.');
  }
  res.json({ learned, person: publicPerson(access(req.user.id, req.person.uuid)) });
});

// ---------------------------------------------------------------- sous-routeurs par domaine

router.use('/', notesRoutes);
router.use('/', ideasRoutes);
router.use('/', boardRoutes);
router.use('/', searchRoutes);
router.use('/', invitesRoutes);
