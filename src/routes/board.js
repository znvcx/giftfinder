// Routes des fêtes, vue d'ensemble, calendrier, liste de courses et question de la semaine.
import { Router } from 'express';
import { listCustomEvents, createCustomEvent, updateCustomEvent, deleteCustomEvent, buildIcs } from '../services/events.js';
import { board, closeQuestion, overview, setBudget, setPersonBudget, shoppingList } from '../services/gifts.js';

export const router = Router();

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

/** La question de la semaine a reçu sa réponse, ou attendra la suivante. */
router.delete('/question', (req, res) => {
  closeQuestion(req.user);
  res.json({ ok: true });
});
