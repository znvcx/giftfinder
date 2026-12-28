// Routes des idées de cadeaux, demandes, critères, lecture de liens, parts et commentaires.
import { Router } from 'express';
import { q, tx, uuid } from '../db/index.js';
import { HttpError, cleanText, clamp } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { publicPerson } from '../services/people.js';
import { ownWishes, readWish, addWish, editWish, dropWish, wishImage, saveCriteria, saveDetail, clearDetail, setCriteria } from '../services/wishes.js';
import { cleanUrl, readLink } from '../services/links.js';
import { findIdeas, listIdeas, swapIdea, draftCard, KINDS } from '../services/ideas.js';
import { findIdea, setShare, setSharePaid, setViewers, commentsOf, addComment, deleteComment, updateGift } from '../services/gifts.js';
import { withPerson, giver, refOf, aiLimit } from './people-helpers.js';

export const router = Router();
withPerson(router);

const ideas = (req) => listIdeas(req.person, req.user.id);

router.get('/people/:id/ideas', giver, (req, res) => res.json({ ideas: ideas(req) }));

router.post('/people/:id/ideas', giver, async (req, res) => {
  const b = req.body;
  aiLimit(req);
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
    saveDetail(req.person, id, parsed.detail);
    saveCriteria(req.person, id, parsed.criteria);
    if (Array.isArray(req.body.viewers)) setViewers(req.person, req.user, id, req.body.viewers);
  });
  return res.status(201).json({ id, ideas: ideas(req), person: publicPerson(req.person) });
});

/** Modifie une idée gardée/réservée (nom, lien, prix, critères). Ce que la personne a demandé elle-même reste tel quel. */
router.put('/people/:id/ideas/:idea/edit', giver, async (req, res) => {
  const editable = () => {
    const i = findIdea(req.person, req.params.idea);
    if (i.wished === 'self') throw new HttpError(403, `Cette demande vient de ${req.person.name} : elle ne peut pas être modifiée.`);
    return i;
  };
  const before = editable();
  const keep = !!before.url && cleanUrl(req.body.url) === before.url;
  const parsed = await readWish(req.user, keep ? { ...req.body, url: '', price: req.body.price ?? '' } : req.body);
  const title = cleanText(parsed.title, 140).replace(/\s+/g, ' ');
  if (title.length < 2) throw new HttpError(400, 'Écris le nom de l’idée.');
  tx(() => {
    // Relit l'idée après la lecture asynchrone du lien : supprimée, ou demandée par la personne entre-temps.
    const current = editable();
    q.run('UPDATE ideas SET title = ?, search = ? WHERE uuid = ?', title, title, current.uuid);
    if (keep) {
      const details = req.body.details !== undefined ? (cleanText(req.body.details, 500) || null) : current.details;
      q.run('UPDATE ideas SET price_min = ?, price_max = ?, currency = ?, details = ? WHERE uuid = ?', parsed.detail?.price ?? null, parsed.detail?.price ?? null, parsed.detail?.currency || current.currency, details, current.uuid);
    } else if (parsed.detail) {
      saveDetail(req.person, current.uuid, parsed.detail);
    } else if (req.body.url === '' && req.body.price === '') {
      clearDetail(current.uuid);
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
