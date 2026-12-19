// Liste de souhaits publique (lecture seule + réservation anonyme pour les proches sans compte).
import { Router } from 'express';
import { q } from '../db/index.js';
import { rateLimit } from '../lib/auth.js';
import { HttpError, cleanText, criteriaLines } from '../lib/util.js';
import { findPublicWishLink } from '../services/circle.js';

export const router = Router();

function wishlistPayload(link) {
  const wishes = q
    .all(
      `SELECT i.uuid, i.title, i.priority, i.url, i.site, i.details, i.price_max, i.currency, i.criteria_self, i.detail_by, i.status,
              w.version AS image, c.claimed_at, c.claimer_name
       FROM ideas i
       LEFT JOIN wish_images w ON w.idea = i.uuid
       LEFT JOIN public_wish_claims c ON c.idea = i.uuid
       WHERE i.person_id = ? AND i.wished = 'self' AND i.withdrawn = 0 AND i.status IN ('kept', 'reserved')
       ORDER BY i.priority DESC, i.created_at DESC, i.rowid DESC`,
      link.person_id
    )
    .map((w) => ({
      id: w.uuid,
      title: w.title,
      priority: !!w.priority,
      criteria: criteriaLines(w.criteria_self),
      ...(w.detail_by === 'self' ? { url: w.url, site: w.site, details: w.details, price: w.price_max, currency: w.currency, image: w.image } : {}),
      claimed: w.status === 'reserved' || !!w.claimed_at,
      claimedExternally: !!w.claimed_at,
    }));
  return {
    person: link.person_name,
    from: link.author_name,
    wishes,
  };
}

router.get('/:token', (req, res) => {
  rateLimit(`wishlist-read:${req.ip}`, 60);
  const link = findPublicWishLink(req.params.token);
  res.json(wishlistPayload(link));
});

router.get('/:token/:wish/image', (req, res) => {
  rateLimit(`wishlist-img:${req.ip}`, 120);
  const link = findPublicWishLink(req.params.token);
  const image = q.one(
    `SELECT w.type, w.data FROM wish_images w JOIN ideas i ON i.uuid = w.idea
     WHERE i.uuid = ? AND i.person_id = ? AND i.wished = 'self' AND i.withdrawn = 0 AND i.detail_by = 'self'`,
    String(req.params.wish), link.person_id
  );
  if (!image) throw new HttpError(404, 'Image introuvable.');
  res.set({ 'Content-Type': image.type, 'Cache-Control': 'public, max-age=604800' }).end(Buffer.from(image.data));
});

router.post('/:token/:wish/claim', (req, res) => {
  rateLimit(`wishlist-claim:${req.ip}`, 30);
  const link = findPublicWishLink(req.params.token);
  const idea = q.one(
    "SELECT uuid, status FROM ideas WHERE uuid = ? AND person_id = ? AND wished = 'self' AND withdrawn = 0 AND status IN ('kept', 'reserved')",
    String(req.params.wish), link.person_id
  );
  if (!idea) throw new HttpError(404, 'Souhait introuvable.');
  if (idea.status === 'reserved') throw new HttpError(409, 'Un proche s’en occupe déjà.');
  const claim = req.body.claim !== false;
  if (claim) {
    const name = cleanText(req.body.name, 40) || null;
    q.run(
      'INSERT INTO public_wish_claims (idea, claimer_name) VALUES (?, ?) ON CONFLICT (idea) DO UPDATE SET claimer_name = excluded.claimer_name',
      idea.uuid, name
    );
  } else {
    q.run('DELETE FROM public_wish_claims WHERE idea = ?', idea.uuid);
  }
  res.json(wishlistPayload(link));
});
