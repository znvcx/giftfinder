import { Router } from 'express';
import { q, tx, uuid } from '../db/index.js';
import { HttpError, cleanText, clamp, criteriaLines, jsonParse } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { TOPICS } from '../data/taxonomy.js';
import { ITEM_BY_ID } from '../data/catalogue.js';
import { access, requireGiver, tastes, publicPerson, ageOf, RELATIONS, daysUntil } from '../services/people.js';
import { answerCard, undoCard } from '../services/cards.js';
import { createPerson, ensureSelf, leavePerson, createInvite, createGuestLink } from '../services/circle.js';
import { nextCards } from '../services/discover.js';
import { NOTE_KINDS, setTaste, editTaste, dropTaste, addCustom, addInterest, addBelonging, learnLocally, learnWithAI, refineTopic } from '../services/learn.js';
import { ownWishes, readWish, addWish, editWish, dropWish, wishImage, saveCriteria, setCriteria } from '../services/wishes.js';
import { cleanUrl, readLink } from '../services/links.js';
import { inferLocally, readClues } from '../services/clues.js';
import { findIdeas, swapIdea, draftCard, publicIdea, KINDS } from '../services/ideas.js';
import { board, closeQuestion, findIdea, followUps, ideaSql, moveBirthday, setBudget, setShare, updateGift, weeklyQuestion } from '../services/gifts.js';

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

// ---------------------------------------------------------------- accueil

router.get('/home', (req, res) => {
  const people = q.all('SELECT p.*, m.relation, m.role FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? ORDER BY p.created_at', req.user.id).map((p) => publicPerson({ ...p, as: 'giver', source: 'others' }));
  const me = { ...ensureSelf(req.user), as: 'self', source: 'self' };
  const followed = !!q.one('SELECT 1 FROM members WHERE person_id = ?', me.id);
  res.json({ people, self: { ...publicPerson(me), followed, wishes: ownWishes(me) }, christmasIn: daysUntil('12-25'), asks: followUps(req.user), question: weeklyQuestion(req.user) });
});

router.post('/people', (req, res) => {
  if (q.one('SELECT COUNT(*) AS n FROM members WHERE user_id = ?', req.user.id).n >= 200) throw new HttpError(400, 'Deux cents profils au maximum.');
  const id = createPerson(req.user.id, { name: validName(req.body.name), relation: validRelation(req.body.relation), birthday: validBirthday(req.body.birthday) });
  const p = access(req.user.id, id);
  // Centres d'intérêt écrits dès la création : pas besoin de passer par les cartes.
  const interests = (Array.isArray(req.body.interests) ? req.body.interests : []).slice(0, 40);
  tx(() => interests.forEach((i) => addInterest(p, req.user.id, i?.label, i?.level === 2 ? 2 : 1)));
  res.status(201).json({ person: publicPerson(p) });
});

// ---------------------------------------------------------------- une personne

function detail(req) {
  const p = access(req.user.id, req.person.uuid);
  const circle = q.all('SELECT u.uuid, u.name, m.role, m.user_id FROM members m JOIN users u ON u.id = m.user_id WHERE m.person_id = ? ORDER BY m.created_at', p.id);
  return {
    person: publicPerson(p),
    circle: circle.map((m) => ({ id: m.uuid, name: m.name, owner: m.role === 'owner', me: m.user_id === req.user.id })),
    canManage: p.as === 'self' || p.role === 'owner',
  };
}

router.get('/people/:id', (req, res) => res.json(detail(req)));

router.patch('/people/:id', (req, res) => {
  const { body: b, person: p } = req;
  if (b.name !== undefined) q.run('UPDATE people SET name = ? WHERE id = ?', validName(b.name), p.id);
  if (b.birthday !== undefined) {
    const birthday = validBirthday(b.birthday);
    if (birthday !== p.birthday) moveBirthday(p, birthday);
    q.run('UPDATE people SET birthday = ? WHERE id = ?', birthday, p.id);
  }
  if (b.palette !== undefined) q.run('UPDATE people SET palette = ? WHERE id = ?', clamp(Math.trunc(Number(b.palette)) || 0, 0, 7), p.id);
  if (p.as === 'giver') {
    if (b.relation !== undefined) q.run('UPDATE members SET relation = ? WHERE person_id = ? AND user_id = ?', validRelation(b.relation), p.id, req.user.id);
    if (b.ageShift !== undefined) q.run('UPDATE people SET age_shift = ? WHERE id = ?', clamp(Math.trunc(Number(b.ageShift)) || 0, -4, 4), p.id);
  }
  res.json(detail(req));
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
  return { tastes: [...t.values()].map(({ age, ...x }) => x), wants: [...wants.values()], person: publicPerson(p) };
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

const belongings = (p) =>
  q
    .all(`SELECT b.*, u.name AS author FROM belongings b JOIN users u ON u.id = b.author_id WHERE b.person_id = ?${p.as === 'self' ? " AND b.source = 'self'" : ''} ORDER BY b.created_at DESC, b.rowid DESC`, p.id)
    .map((b) => ({ id: b.uuid, label: b.label, author: b.author, bySelf: b.source === 'self', date: b.created_at }));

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

const noteRow = (n, userId) => ({ id: n.uuid, kind: n.kind, text: n.text, on: n.happened_on, learned: jsonParse(n.learned, []), author: n.author, mine: n.author_id === userId, bySelf: n.source === 'self' });
const noteSql = 'SELECT n.*, u.name AS author FROM notes n JOIN users u ON u.id = n.author_id WHERE n.person_id = ?';
function ownNote(req) {
  const n = q.one(`${noteSql} AND n.uuid = ? AND n.author_id = ?`, req.person.id, req.params.note, req.user.id);
  if (!n) throw new HttpError(404, 'Note introuvable.');
  return n;
}

router.get('/people/:id/notes', (req, res) => {
  const p = req.person;
  const rows = q.all(`${noteSql}${p.as === 'self' ? " AND n.source = 'self'" : ''} ORDER BY n.happened_on DESC, n.created_at DESC, n.rowid DESC LIMIT 300`, p.id);
  res.json({ notes: rows.map((n) => noteRow(n, req.user.id)) });
});

router.post('/people/:id/notes', (req, res) => {
  const p = req.person;
  rateLimit(`notes:${req.user.id}`, 120, 3600_000, 'Beaucoup de notes à la fois : réessaie dans un moment.');
  const kind = Object.hasOwn(NOTE_KINDS, req.body.kind) ? req.body.kind : 'other';
  const text = cleanText(req.body.text, 600);
  if (text.length < 2) throw new HttpError(400, 'Écris quelques mots.');
  const today = new Date().toISOString().slice(0, 10);
  const on = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.on || '')) && !Number.isNaN(Date.parse(req.body.on)) ? req.body.on : today;
  // Une note écrite sans réseau peut partir deux fois : on ne la garde qu'une.
  const ref = refOf(req.body.ref);
  const twin = ref && q.one(`${noteSql} AND n.uuid = ? AND n.author_id = ?`, p.id, ref, req.user.id);
  if (twin) return res.json({ note: noteRow(twin, req.user.id), person: publicPerson(p) });
  const note = { uuid: ref && !q.one('SELECT 1 FROM notes WHERE uuid = ?', ref) ? ref : uuid(), kind, text };
  tx(() => {
    q.run('INSERT INTO notes (uuid, person_id, kind, text, happened_on, source, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)', note.uuid, p.id, kind, text, on, p.source, req.user.id);
    learnLocally(p, req.user.id, note);
  });
  return res.status(201).json({ note: noteRow(q.one(`${noteSql} AND n.uuid = ?`, p.id, note.uuid), req.user.id), person: publicPerson(p) });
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
  res.json({ note: noteRow(ownNote(req), req.user.id), person: publicPerson(req.person) });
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
  res.json({ note: noteRow(ownNote(req), req.user.id), person: publicPerson(p) });
});

router.delete('/people/:id/notes/:note', (req, res) => {
  q.run('DELETE FROM notes WHERE uuid = ?', ownNote(req).uuid);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- idées (jamais pour la personne concernée)

// Une demande retirée disparaît, sauf pour qui s'en occupait.
const ideas = (req) =>
  q
    .all(`${ideaSql} AND ((i.status IN ('kept', 'reserved', 'given') AND NOT (i.withdrawn = 1 AND i.status = 'kept')) OR (i.status = 'new' AND i.author_id = ?)) ORDER BY i.created_at DESC, i.rowid`, req.person.id, req.user.id)
    .map((i) => publicIdea(i, req.user.id));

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

/** Idée trouvée soi-même. */
router.post('/people/:id/ideas/own', giver, (req, res) => {
  const title = cleanText(req.body.title, 140);
  if (title.length < 2) throw new HttpError(400, 'Écris ton idée.');
  const ref = refOf(req.body.ref);
  const twin = ref && q.one('SELECT author_id, person_id FROM ideas WHERE uuid = ?', ref);
  if (twin?.author_id === req.user.id && twin.person_id === req.person.id) return res.json({ ideas: ideas(req), person: publicPerson(req.person) });
  const id = ref && !twin ? ref : uuid();
  q.run("INSERT INTO ideas (uuid, person_id, title, search, currency, engine, status, author_id) VALUES (?, ?, ?, ?, ?, 'own', 'kept', ?)", id, req.person.id, title, title, req.user.currency, req.user.id);
  saveCriteria(req.person, id, criteriaLines(req.body.criteria));
  return res.status(201).json({ ideas: ideas(req), person: publicPerson(req.person) });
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
  setShare(req.person, req.user, req.params.idea, req.body.amount);
  res.json({ ideas: ideas(req), person: publicPerson(req.person) });
});

/** Brouillon du mot qui accompagne le cadeau. Rien n'est enregistré tant que la personne qui offre ne l'a pas décidé. */
router.post('/people/:id/ideas/:idea/card', giver, async (req, res) => {
  aiLimit(req);
  res.json(await draftCard(req.person, req.user, findIdea(req.person, req.params.idea)));
});

// ---------------------------------------------------------------- fêtes

router.get('/board', (req, res) => res.json(board(req.user)));
router.put('/board/budget', (req, res) => {
  setBudget(req.user, String(req.body.event), req.body.amount);
  res.json(board(req.user));
});
/** La question de la semaine a reçu sa réponse, ou attendra la suivante. */
router.delete('/question', (req, res) => {
  closeQuestion(req.user);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- invitations

router.get('/people/:id/invites', (req, res) => {
  const rows = q.all("SELECT uuid, kind, expires_at FROM invites WHERE person_id = ? AND author_id = ? AND expires_at > datetime('now')", req.person.id, req.user.id);
  const guest = q.one("SELECT expires_at, used_at FROM guest_links WHERE person_id = ? AND author_id = ? AND expires_at > datetime('now')", req.person.id, req.user.id);
  res.json({ invites: rows.map((i) => ({ id: i.uuid, kind: i.kind, expiresAt: i.expires_at })), guest: guest ? { expiresAt: guest.expires_at, usedAt: guest.used_at } : null });
});
router.post('/people/:id/invites', (req, res) => {
  const p = req.person;
  const kind = req.body.kind === 'claim' ? 'claim' : 'contribute';
  if (kind === 'claim' && (p.as === 'self' || p.self_user_id)) throw new HttpError(400, 'Cette personne a déjà relié son compte.');
  rateLimit(`invite:${req.user.id}`, 40, 3600_000);
  res.status(201).json(createInvite(p.id, req.user.id, kind));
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
