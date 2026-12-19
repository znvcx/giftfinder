// Répondre sans compte : la personne concernée ouvre un lien, dit ce qu'elle aimerait recevoir et trie des cartes.
// Elle parle pour elle-même (source = 'self') et ne relit que ses propres réponses.
import { Router } from 'express';
import { q, tx } from '../db/index.js';
import { cleanText } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { findGuest } from '../services/circle.js';
import { nextCards } from '../services/discover.js';
import { answerCard, undoCard } from '../services/cards.js';
import { addWish, dropWish, ownWishes } from '../services/wishes.js';
import { publicPerson } from '../services/people.js';

export const router = Router();

router.param('token', (req, _res, next, token) => {
  rateLimit(`guest:${req.ip}`, 400);
  req.guest = findGuest(token);
  next();
});
const wishes = (p) => ownWishes(p).map((w) => ({ id: w.id, title: w.title }));
// L'identifiant du profil ne sort pas : le lien ne doit rien ouvrir d'autre.
const face = (p) => {
  const { name, palette, motifs, likes } = publicPerson(p);
  return { id: 'invite', as: 'self', name, palette, motifs, likes };
};
const used = (g) => q.run("UPDATE guest_links SET used_at = datetime('now') WHERE token_hash = ?", g.hash);

router.get('/:token', (req, res) => {
  const { person, author } = req.guest;
  res.json({ person: face(person), from: author.name, wishes: wishes(person) });
});
router.get('/:token/cards', (req, res) => {
  const exclude = String(req.query.exclude || '').split(',').slice(0, 40);
  res.json({ cards: nextCards(req.guest.person, { exclude }) });
});
router.post('/:token/cards', (req, res) => {
  const { person, author } = req.guest;
  answerCard(person, author.id, req.body);
  used(req.guest);
  res.json({ person: face(person) });
});
router.delete('/:token/cards', (req, res) => {
  undoCard(req.guest.person, req.body);
  res.json({ person: face(req.guest.person) });
});
// Le titre seulement : sans compte, le serveur ne va lire aucune page.
router.post('/:token/wishes', (req, res) => {
  const { person, author } = req.guest;
  tx(() => addWish(person, author, { title: cleanText(req.body.title, 140) }));
  used(req.guest);
  res.status(201).json({ wishes: wishes(person) });
});
router.delete('/:token/wishes/:wish', (req, res) => {
  const { person, author } = req.guest;
  dropWish(person, author, req.params.wish, false);
  res.json({ wishes: wishes(person) });
});
