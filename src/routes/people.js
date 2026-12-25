import { Router } from 'express';
import { q, tx, uuid } from '../db/index.js';
import { HttpError, cleanText, clamp, criteriaLines, fold, jsonParse } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { TOPICS } from '../data/taxonomy.js';
import { ITEM_BY_ID } from '../data/catalogue.js';
import { access, ideaSeen, requireGiver, tastes, publicPerson, ageOf, RELATIONS, daysUntil } from '../services/people.js';
import { answerCard, undoCard } from '../services/cards.js';
import { createPerson, ensureSelf, leavePerson, createInvite, createGuestLink, mergeProfiles, createPublicWishLink } from '../services/circle.js';
import { listGroups, pendingGroupInvites, addPersonToGroup } from '../services/groups.js';
import { addPhoto, photosByOwner, getPhoto, deletePhoto } from '../services/photos.js';
import { listCustomEvents, createCustomEvent, updateCustomEvent, deleteCustomEvent, buildIcs } from '../services/events.js';
import { nextCards } from '../services/discover.js';
import { NOTE_KINDS, setTaste, editTaste, dropTaste, revalidateTaste, addCustom, addInterest, addBelonging, learnLocally, learnWithAI, refineTopic } from '../services/learn.js';
import { ownWishes, readWish, addWish, editWish, dropWish, wishImage, saveCriteria, setCriteria } from '../services/wishes.js';
import { cleanUrl, readLink } from '../services/links.js';
import { inferLocally, readClues } from '../services/clues.js';
import { findIdeas, swapIdea, draftCard, publicIdea, KINDS } from '../services/ideas.js';
import { board, closeQuestion, findIdea, followUps, ideaSql, moveBirthday, overview, setBudget, setPersonBudget, setShare, setSharePaid, setViewers, shoppingList, commentsOf, addComment, deleteComment, updateGift, weeklyQuestion } from '../services/gifts.js';

export const router = Router();

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LEVELS = [-1, 1, 2];
/** Identifiant choisi par l'appareil qui envoie, ou null. */
const refOf = (v) => (UUID.test(String(v ?? '')) ? String(v).toLowerCase() : null);

router.param('id', (req, _res, next, id) => {
  req.person = access(req.user.id, id);
  next();
});
const giver = (req, _res, next) => {
  requireGiver(req.person);
  next();
};

const validName = (v) => {
  const name = cleanText(v, 40);
  if (!name) throw new HttpError(400, 'Indique un prénom ou un surnom.');
  return name;
};
const validRelation = (v) => (Object.hasOwn(RELATIONS, v) ? v : 'autre');
function validBirthday(v) {
  if (v == null || v === '') return null;
  const m = /^(\d{2})-(\d{2})$/.exec(String(v));
  const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!m || !days[m[1] - 1] || m[2] < 1 || Number(m[2]) > days[m[1] - 1]) throw new HttpError(400, 'Cette date n’existe pas.');
  return v;
}

function validBirthYear(v) {
  if (v == null || v === '') return null;
  const n = Math.trunc(Number(v));
  const y = new Date().getFullYear();
  if (!Number.isFinite(n) || n < 1900 || n > y) throw new HttpError(400, `Indique une année entre 1900 et ${y}.`);
  return n;
}

// ---------------------------------------------------------------- accueil

router.get('/home', (req, res) => {
  const people = q.all('SELECT p.*, m.relation, m.role, m.pinned FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? ORDER BY m.pinned DESC, p.created_at', req.user.id).map((p) => publicPerson({ ...p, as: 'giver', source: 'others', viewer: req.user.id }));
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
  rateLimit(`ai:${req.user.id}`, 60, 3600_000, 'Beaucoup de demandes à la fois : réessaie dans un moment.');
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

function validIsoDate(v) {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}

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
  const r = q.run('DELETE FROM belongings WHERE uuid = ? AND person_id = ? AND source = ?', req.params.item, req.person.id, req.person.source);
  if (!r.changes) throw new HttpError(404, 'Objet introuvable, ou noté par la personne elle-même.');
  res.json({ belongings: belongings(req.person) });
});

// ---------------------------------------------------------------- ce que les ajouts révèlent

/** Lecture par l'IA des demandes, objets et intérêts en attente, demandée juste après un ajout. */
router.post('/people/:id/learn', async (req, res) => {
  rateLimit(`ai:${req.user.id}`, 60, 3600_000, 'Beaucoup de demandes à la fois : réessaie dans un moment.');
  let learned;
  try {
    learned = await readClues(req.person, req.user);
  } catch (err) {
    console.error('[indices]', err.message);
    throw new HttpError(502, 'L’ajout est enregistré. Le moteur IA le lira la prochaine fois.');
  }
  res.json({ learned, person: publicPerson(access(req.user.id, req.person.uuid)) });
});

// ---------------------------------------------------------------- carnet

const noteRow = (n, userId, photosMap = null) => ({ id: n.uuid, kind: n.kind, text: n.text, on: n.happened_on, pinned: !!n.pinned, learned: jsonParse(n.learned, []), author: n.author, mine: n.author_id === userId, bySelf: n.source === 'self', photos: photosMap ? (photosMap.get(n.uuid) || []) : [] });
const noteSql = 'SELECT n.*, u.name AS author FROM notes n JOIN users u ON u.id = n.author_id WHERE n.person_id = ?';
function ownNote(req) {
  const n = q.one(`${noteSql} AND n.uuid = ? AND n.author_id = ?`, req.person.id, req.params.note, req.user.id);
  if (!n) throw new HttpError(404, 'Note introuvable.');
  return n;
}

router.get('/people/:id/notes', (req, res) => {
  const p = req.person;
  const photos = photosByOwner(p, 'note');
  const rows = q.all(`${noteSql}${p.as === 'self' ? " AND n.source = 'self'" : ''} ORDER BY n.pinned DESC, n.happened_on DESC, n.created_at DESC, n.rowid DESC LIMIT 300`, p.id);
  res.json({ notes: rows.map((n) => noteRow(n, req.user.id, photos)) });
});

router.post('/people/:id/notes', (req, res) => {
  const p = req.person;
  rateLimit(`notes:${req.user.id}`, 120, 3600_000, 'Beaucoup de notes à la fois : réessaie dans un moment.');
  const kind = Object.hasOwn(NOTE_KINDS, req.body.kind) ? req.body.kind : 'other';
  const text = cleanText(req.body.text, 600);
  if (text.length < 2) throw new HttpError(400, 'Écris quelques mots.');
  const today = new Date().toISOString().slice(0, 10);
  const on = validIsoDate(req.body.on) || today;
  // Une note écrite sans réseau peut partir deux fois : on ne la garde qu'une.
  const ref = refOf(req.body.ref);
  const twin = ref && q.one(`${noteSql} AND n.uuid = ? AND n.author_id = ?`, p.id, ref, req.user.id);
  if (twin) return res.json({ note: noteRow(twin, req.user.id, photosByOwner(p, 'note')), person: publicPerson(p) });
  const note = { uuid: ref && !q.one('SELECT 1 FROM notes WHERE uuid = ?', ref) ? ref : uuid(), kind, text };
  tx(() => {
    q.run('INSERT INTO notes (uuid, person_id, kind, text, happened_on, source, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)', note.uuid, p.id, kind, text, on, p.source, req.user.id);
    learnLocally(p, req.user.id, note);
  });
  return res.status(201).json({ note: noteRow(q.one(`${noteSql} AND n.uuid = ?`, p.id, note.uuid), req.user.id), person: publicPerson(p) });
});

/** Modifie une note (texte, genre, date) ou l'épingle. */
router.patch('/people/:id/notes/:note', (req, res) => {
  const p = req.person;
  const note = q.one(`${noteSql} AND n.uuid = ?${p.as === 'self' ? " AND n.source = 'self'" : ''}`, p.id, req.params.note);
  if (!note) throw new HttpError(404, 'Note introuvable.');
  const b = req.body;
  if (b.pinned !== undefined && (b.text === undefined && b.kind === undefined && b.on === undefined)) {
    q.run('UPDATE notes SET pinned = ? WHERE uuid = ?', b.pinned ? 1 : 0, note.uuid);
  } else {
    if (note.author_id !== req.user.id) throw new HttpError(403, 'Seule la personne qui a écrit cette note peut la modifier.');
    const kind = b.kind !== undefined && Object.hasOwn(NOTE_KINDS, b.kind) ? b.kind : note.kind;
    const text = b.text !== undefined ? cleanText(b.text, 600) : note.text;
    if (text.length < 2) throw new HttpError(400, 'Écris quelques mots.');
    const on = b.on !== undefined ? (validIsoDate(b.on) || note.happened_on) : note.happened_on;
    const pinned = b.pinned !== undefined ? (b.pinned ? 1 : 0) : note.pinned;
    q.run('UPDATE notes SET kind = ?, text = ?, happened_on = ?, pinned = ? WHERE uuid = ?', kind, text, on, pinned, note.uuid);
  }
  res.json({ note: noteRow(q.one(`${noteSql} AND n.uuid = ?`, p.id, note.uuid), req.user.id, photosByOwner(p, 'note')), person: publicPerson(p) });
});

// ---------------------------------------------------------------- photos jointes

router.post('/people/:id/photos', (req, res) => {
  rateLimit(`photo:${req.user.id}`, 60, 3600_000, 'Beaucoup de photos envoyées à la fois.');
  const photo = addPhoto(req.person, req.user.id, req.body);
  res.status(201).json({ photo });
});
router.get('/people/:id/photos/:photo', (req, res) => {
  const row = getPhoto(req.person, req.params.photo);
  res
    .set({
      'Content-Type': row.type,
      'Content-Disposition': `inline; filename="${row.filename}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox",
      'Cache-Control': 'private, max-age=604800',
    })
    .end(Buffer.from(row.data));
});
router.delete('/people/:id/photos/:photo', (req, res) => {
  deletePhoto(req.person, req.user.id, req.params.photo);
  res.json({ ok: true });
});

/** Relecture de la note par l'IA, demandée juste après l'ajout (sans faire attendre l'enregistrement). */
router.post('/people/:id/notes/:note/learn', async (req, res) => {
  const note = ownNote(req);
  rateLimit(`learn:${note.uuid}`, 3);
  rateLimit(`ai:${req.user.id}`, 60, 3600_000, 'Beaucoup de demandes à la fois : réessaie dans un moment.');
  try {
    await learnWithAI(req.person, req.user, note);
  } catch (err) {
    console.error('[carnet]', err.message);
    throw new HttpError(502, 'La note est enregistrée, mais le moteur IA n’a pas pu la relire.');
  }
  res.json({ note: noteRow(ownNote(req), req.user.id, photosByOwner(req.person, 'note')), person: publicPerson(req.person) });
});

/** Retire une chose mal comprise. */
router.delete('/people/:id/notes/:note/learned/:what', (req, res) => {
  const note = ownNote(req);
  const p = req.person;
  const learned = jsonParse(note.learned, []);
  const x = learned.find((l) => l.id === req.params.what);
  if (x) {
    tx(() => {
      if (x.type === 'own') q.run('DELETE FROM belongings WHERE uuid = ? AND person_id = ?', x.id, p.id);
      else q.run('DELETE FROM interests WHERE person_id = ? AND topic = ? AND source = ?', p.id, x.id, p.source);
      if (x.id.startsWith('c:')) q.run('DELETE FROM custom_topics WHERE uuid = ? AND person_id = ? AND source = ?', x.id.slice(2), p.id, p.source);
      q.run('UPDATE notes SET learned = ? WHERE uuid = ?', JSON.stringify(learned.filter((l) => l !== x)), note.uuid);
    });
  }
  res.json({ note: noteRow(ownNote(req), req.user.id, photosByOwner(p, 'note')), person: publicPerson(p) });
});

router.delete('/people/:id/notes/:note', (req, res) => {
  q.run('DELETE FROM notes WHERE uuid = ?', ownNote(req).uuid);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- idées (jamais pour la personne concernée)

// Une demande retirée disparaît, sauf pour qui s'en occupait.
const ideas = (req) => {
  const p = req.person;
  const rows = q.all(
    `${ideaSql} AND ((i.status IN ('kept', 'reserved', 'given') AND NOT (i.withdrawn = 1 AND i.status = 'kept')) OR (i.status = 'new' AND i.author_id = ?)) AND ${ideaSeen()} ORDER BY i.created_at DESC, i.rowid`,
    p.id, req.user.id, req.user.id
  );
  if (!rows.length) return [];
  const photos = photosByOwner(p, 'idea');
  const commentCounts = new Map(q.all('SELECT idea, COUNT(*) AS n FROM idea_comments WHERE person_id = ? GROUP BY idea', p.id).map((r) => [r.idea, r.n]));
  const pubClaims = new Map(q.all('SELECT c.idea, c.claimer_name, c.claimed_at FROM public_wish_claims c JOIN ideas i ON i.uuid = c.idea WHERE i.person_id = ?', p.id).map((r) => [r.idea, { name: r.claimer_name || null, at: r.claimed_at }]));
  const shares = new Map();
  for (const s of q.all('SELECT s.idea, s.amount, s.paid, s.user_id, u.uuid, u.name FROM gift_shares s JOIN ideas i ON i.uuid = s.idea JOIN users u ON u.id = s.user_id WHERE i.person_id = ? ORDER BY s.rowid', p.id)) {
    let list = shares.get(s.idea);
    if (!list) shares.set(s.idea, (list = []));
    list.push({ userId: s.uuid, name: s.name, amount: s.amount, paid: !!s.paid, me: s.user_id === req.user.id });
  }
  const meta = { photos, commentCounts, pubClaims, shares };
  return rows.map((i) => publicIdea(i, req.user.id, meta));
};

router.get('/people/:id/ideas', giver, (req, res) => res.json({ ideas: ideas(req) }));

router.post('/people/:id/ideas', giver, async (req, res) => {
  const b = req.body;
  rateLimit(`ai:${req.user.id}`, 60, 3600_000, 'Beaucoup de demandes à la fois : réessaie dans un moment.');
  const money = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : clamp(Math.round(Number(v)), 0, 100_000));
  const o = { occasion: cleanText(b.occasion, 60), budget: [money(b.min), money(b.max)], kind: Object.hasOwn(KINDS, b.kind) ? b.kind : null, wish: cleanText(b.wish, 300), fast: b.fast === true };
  const r = await findIdeas(req.person, req.user, o);
  res.json({ ...r, ideas: ideas(req), person: publicPerson(req.person) });
});

// ---------------------------------------------------------------- cadeaux demandés

router.get('/people/:id/wishes', (req, res) => {
  if (req.person.as !== 'self') throw new HttpError(404, 'Les demandes de cette personne sont dans ses idées.');
  res.json({ wishes: ownWishes(req.person) });
});

/** Lit la page d'un cadeau pour remplir le formulaire : nom, prix, image. */
router.post('/links/read', async (req, res) => {
  const url = cleanUrl(req.body.url);
  if (!url) throw new HttpError(400, 'Colle l’adresse de la page du cadeau.');
  let page;
  try {
    page = await readLink(req.user, url);
  } catch (err) {
    if (err.status === 429) throw err;
    throw new HttpError(502, 'Cette page n’a pas pu être lue. Le lien sera gardé : écris toi-même le nom et le prix.');
  }
  const { image, ...info } = page;
  res.json({ ...info, image: image && `data:${image.type};base64,${image.data.toString('base64')}` });
});

router.get('/people/:id/wishes/:wish/image', (req, res) => {
  const image = wishImage(req.person, req.params.wish);
  // L'adresse change avec l'image (?v=) : le navigateur peut la garder.
  res.set({ 'Content-Type': image.type, 'Cache-Control': 'private, max-age=604800' }).end(Buffer.from(image.data));
});

router.post('/people/:id/wishes', async (req, res) => {
  const p = req.person;
  const wish = await readWish(req.user, req.body);
  const learned = tx(() => addWish(p, req.user, wish));
  res.status(201).json({ ...(p.as === 'self' ? { wishes: ownWishes(p) } : { ideas: ideas(req) }), learned, person: publicPerson(p) });
});
router.patch('/people/:id/wishes/:wish', async (req, res) => {
  const p = req.person;
  const learned = await editWish(p, req.user, req.params.wish, req.body);
  res.json({ wishes: ownWishes(p), learned, person: publicPerson(p) });
});
router.delete('/people/:id/wishes/:wish', (req, res) => {
  dropWish(req.person, req.user, req.params.wish, req.body?.have === true);
  res.json({ wishes: ownWishes(req.person) });
});

/** Critères d'un cadeau réussi, un par ligne : sur ses propres demandes, ou sur une idée gardée pour un proche. */
router.put('/people/:id/criteria/:idea', (req, res) => {
  const p = req.person;
  setCriteria(p, req.params.idea, req.body.criteria);
  res.json(p.as === 'self' ? { wishes: ownWishes(p) } : { ideas: ideas(req) });
});

/** Idée trouvée soi-même (accepte aussi lien, prix et critères). */
router.post('/people/:id/ideas/own', giver, async (req, res) => {
  const ref = refOf(req.body.ref);
  const twin = ref && q.one('SELECT author_id, person_id FROM ideas WHERE uuid = ?', ref);
  if (twin?.author_id === req.user.id && twin.person_id === req.person.id) return res.json({ ideas: ideas(req), person: publicPerson(req.person) });
  const parsed = await readWish(req.user, req.body);
  const title = cleanText(parsed.title, 140).replace(/\s+/g, ' ');
  if (title.length < 2) throw new HttpError(400, parsed.detail?.url ? 'Cette page n’a pas pu être lue : écris le nom de l’idée.' : 'Écris ton idée.');
  const id = ref && !twin ? ref : uuid();
  tx(() => {
    q.run("INSERT INTO ideas (uuid, person_id, title, search, currency, engine, status, author_id) VALUES (?, ?, ?, ?, ?, 'own', 'kept', ?)", id, req.person.id, title, title, req.user.currency, req.user.id);
    if (parsed.detail) {
      const d = parsed.detail;
      q.run('UPDATE ideas SET url = ?, site = ?, details = ?, price_min = ?, price_max = ?, currency = ?, detail_by = ? WHERE uuid = ?', d.url, d.site, d.details, d.price, d.price, d.currency, req.person.source, id);
      if (d.image) q.run('INSERT INTO wish_images (idea, version, type, data) VALUES (?, ?, ?, ?)', id, uuid().slice(0, 8), d.image.type, d.image.data);
    }
    saveCriteria(req.person, id, parsed.criteria);
    if (Array.isArray(req.body.viewers)) setViewers(req.person, req.user, id, req.body.viewers);
  });
  return res.status(201).json({ id, ideas: ideas(req), person: publicPerson(req.person) });
});

/** Modifie une idée gardée/réservée (nom, lien, prix, critères). */
router.put('/people/:id/ideas/:idea/edit', giver, async (req, res) => {
  const before = findIdea(req.person, req.params.idea);
  const keep = !!before.url && cleanUrl(req.body.url) === before.url;
  const parsed = await readWish(req.user, keep ? { ...req.body, url: '', price: req.body.price ?? '' } : req.body);
  const title = cleanText(parsed.title, 140).replace(/\s+/g, ' ');
  if (title.length < 2) throw new HttpError(400, 'Écris le nom de l’idée.');
  tx(() => {
    // Relit l'idée après la lecture asynchrone du lien au cas où elle aurait été supprimée entre-temps.
    const current = findIdea(req.person, req.params.idea);
    q.run('UPDATE ideas SET title = ?, search = ? WHERE uuid = ?', title, title, current.uuid);
    if (keep) {
      const details = req.body.details !== undefined ? (cleanText(req.body.details, 500) || null) : current.details;
      q.run('UPDATE ideas SET price_min = ?, price_max = ?, currency = ?, details = ? WHERE uuid = ?', parsed.detail?.price ?? null, parsed.detail?.price ?? null, parsed.detail?.currency || current.currency, details, current.uuid);
    } else if (parsed.detail) {
      const d = parsed.detail;
      q.run('UPDATE ideas SET url = ?, site = ?, details = ?, price_min = ?, price_max = ?, currency = ?, detail_by = ? WHERE uuid = ?', d.url, d.site, d.details, d.price, d.price, d.currency, req.person.source, current.uuid);
      q.run('DELETE FROM wish_images WHERE idea = ?', current.uuid);
      if (d.image) q.run('INSERT INTO wish_images (idea, version, type, data) VALUES (?, ?, ?, ?)', current.uuid, uuid().slice(0, 8), d.image.type, d.image.data);
    } else if (req.body.url === '' && req.body.price === '') {
      q.run('UPDATE ideas SET url = NULL, site = NULL, details = NULL, price_min = NULL, price_max = NULL WHERE uuid = ?', current.uuid);
      q.run('DELETE FROM wish_images WHERE idea = ?', current.uuid);
    }
    if (req.body.criteria !== undefined) saveCriteria(req.person, current.uuid, parsed.criteria);
  });
  res.json({ ideas: ideas(req), person: publicPerson(req.person) });
});

/** Choisit quels proches voient une idée qu'on a ajoutée. */
router.put('/people/:id/ideas/:idea/viewers', giver, (req, res) => {
  setViewers(req.person, req.user, req.params.idea, req.body.viewers ?? null);
  res.json({ ideas: ideas(req), person: publicPerson(req.person) });
});

/** Suit un cadeau : statut, fête, avancement, prix payé, cadeau commun, mot, accueil. */
router.patch('/people/:id/ideas/:idea', giver, (req, res) => {
  updateGift(req.person, req.user, req.params.idea, req.body);
  res.json({ ideas: ideas(req), person: publicPerson(req.person) });
});

const aiLimit = (req) => rateLimit(`ai:${req.user.id}`, 60, 3600_000, 'Beaucoup de demandes à la fois : réessaie dans un moment.');

/** « Plutôt comme ça » : échange une proposition contre une autre, moins chère, plus originale ou à faire ensemble. */
router.post('/people/:id/ideas/:idea/swap', giver, async (req, res) => {
  aiLimit(req);
  const { id, notice } = await swapIdea(req.person, req.user, findIdea(req.person, req.params.idea), String(req.body.tweak));
  res.json({ ideas: ideas(req), swapped: id, notice, person: publicPerson(req.person) });
});

/** Sa part dans un cadeau commun. */
router.put('/people/:id/ideas/:idea/share', giver, (req, res) => {
  setShare(req.person, req.user, req.params.idea, req.body.amount, req.body.paid);
  res.json({ ideas: ideas(req), person: publicPerson(req.person) });
});

/** Marque une part comme remboursée (ou non). */
router.patch('/people/:id/ideas/:idea/share/:member', giver, (req, res) => {
  setSharePaid(req.person, req.user, req.params.idea, req.params.member, req.body.paid === true);
  res.json({ ideas: ideas(req), person: publicPerson(req.person) });
});

/** Commentaires entre proches sur une idée. */
router.get('/people/:id/ideas/:idea/comments', giver, (req, res) => {
  const i = findIdea(req.person, req.params.idea);
  res.json({ comments: commentsOf(i.uuid, req.user.id) });
});
router.post('/people/:id/ideas/:idea/comments', giver, (req, res) => {
  rateLimit(`comment:${req.user.id}`, 60, 3600_000);
  res.status(201).json({ comments: addComment(req.person, req.user, req.params.idea, req.body.text) });
});
router.delete('/people/:id/ideas/:idea/comments/:comment', giver, (req, res) => {
  res.json({ comments: deleteComment(req.person, req.user, req.params.idea, req.params.comment) });
});

/** Brouillon du mot qui accompagne le cadeau. Rien n'est enregistré tant que la personne qui offre ne l'a pas décidé. */
router.post('/people/:id/ideas/:idea/card', giver, async (req, res) => {
  aiLimit(req);
  res.json(await draftCard(req.person, req.user, findIdea(req.person, req.params.idea)));
});

// ---------------------------------------------------------------- fêtes, calendrier & liste de courses

router.get('/board', (req, res) => res.json(board(req.user)));
router.put('/board/budget', (req, res) => {
  setBudget(req.user, String(req.body.event), req.body.amount);
  res.json(board(req.user));
});
router.get('/overview', (req, res) => res.json(overview(req.user)));
router.put('/overview/budget', (req, res) => {
  setPersonBudget(req.user, req.body.personId, req.body.amount);
  res.json(overview(req.user));
});
router.get('/shopping', (req, res) => res.json({ items: shoppingList(req.user), currency: req.user.currency }));
router.get('/events', (req, res) => res.json({ events: listCustomEvents(req.user) }));
router.post('/events', (req, res) => res.status(201).json({ event: createCustomEvent(req.user, req.body), board: board(req.user) }));
router.patch('/events/:eventId', (req, res) => res.json({ event: updateCustomEvent(req.user, req.params.eventId, req.body), board: board(req.user) }));
router.delete('/events/:eventId', (req, res) => {
  deleteCustomEvent(req.user, req.params.eventId);
  res.json({ board: board(req.user) });
});
router.get('/calendar.ics', (req, res) => {
  res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="giftfinder-fetes.ics"' }).send(buildIcs(req.user));
});

// ---------------------------------------------------------------- recherche globale (respecte la confidentialité)

router.get('/search', (req, res) => {
  const needle = fold(cleanText(req.query.q, 80));
  if (needle.length < 2) return res.json({ results: [] });
  const me = req.user.id;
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
  res.json({ results });
});

/** La question de la semaine a reçu sa réponse, ou attendra la suivante. */
router.delete('/question', (req, res) => {
  closeQuestion(req.user);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- invitations

router.get('/people/:id/invites', (req, res) => {
  const rows = q.all("SELECT uuid, kind, share_self, expires_at FROM invites WHERE person_id = ? AND author_id = ? AND expires_at > datetime('now')", req.person.id, req.user.id);
  const guest = q.one("SELECT expires_at, used_at FROM guest_links WHERE person_id = ? AND author_id = ? AND expires_at > datetime('now')", req.person.id, req.user.id);
  const pubWish = q.one("SELECT expires_at FROM public_wish_links WHERE person_id = ? AND author_id = ? AND expires_at > datetime('now')", req.person.id, req.user.id);
  res.json({ invites: rows.map((i) => ({ id: i.uuid, kind: i.kind, shareSelf: !!i.share_self, expiresAt: i.expires_at })), guest: guest ? { expiresAt: guest.expires_at, usedAt: guest.used_at } : null, wishlistLink: pubWish ? { expiresAt: pubWish.expires_at } : null });
});

/** Lien de liste de souhaits publique (lecture seule + réservation anonyme). */
router.post('/people/:id/wishlist-link', (req, res) => {
  rateLimit(`invite:${req.user.id}`, 40, 3600_000);
  res.status(201).json({ path: createPublicWishLink(req.person.id, req.user.id) });
});
router.delete('/people/:id/wishlist-link', (req, res) => {
  q.run('DELETE FROM public_wish_links WHERE person_id = ? AND author_id = ?', req.person.id, req.user.id);
  res.json({ ok: true });
});
router.post('/people/:id/invites', (req, res) => {
  const p = req.person;
  const kind = req.body.kind === 'claim' ? 'claim' : 'contribute';
  if (kind === 'claim' && (p.as === 'self' || p.self_user_id)) throw new HttpError(400, 'Cette personne a déjà relié son compte.');
  rateLimit(`invite:${req.user.id}`, 40, 3600_000);
  res.status(201).json(createInvite(p.id, req.user.id, kind, { shareSelf: req.body.shareSelf === true }));
});
router.delete('/people/:id/invites/:invite', (req, res) => {
  q.run('DELETE FROM invites WHERE uuid = ? AND person_id = ? AND author_id = ?', req.params.invite, req.person.id, req.user.id);
  res.json({ ok: true });
});

/** Lien pour que la personne réponde sans compte. */
router.post('/people/:id/guest', giver, (req, res) => {
  if (req.person.self_user_id) throw new HttpError(400, 'Cette personne a déjà relié son compte.');
  rateLimit(`invite:${req.user.id}`, 40, 3600_000);
  res.status(201).json({ path: createGuestLink(req.person.id, req.user.id) });
});
router.delete('/people/:id/guest', giver, (req, res) => {
  q.run('DELETE FROM guest_links WHERE person_id = ? AND author_id = ?', req.person.id, req.user.id);
  res.json({ ok: true });
});
