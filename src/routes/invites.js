// Routes des invitations, liens sans compte et listes de souhaits publiques.
import { Router } from 'express';
import { q } from '../db/index.js';
import { HttpError } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { createInvite, createGuestLink, createPublicWishLink } from '../services/circle.js';
import { withPerson, giver } from './people-helpers.js';

export const router = Router();
withPerson(router);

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
