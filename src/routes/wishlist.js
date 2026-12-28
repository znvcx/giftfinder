// Liste de souhaits publique (lecture seule + réservation anonyme pour les proches sans compte).
import { Router } from 'express';
import { q } from '../db/index.js';
import { rateLimit } from '../lib/auth.js';
import { HttpError, cleanText } from '../lib/util.js';
import { findPublicWishLink } from '../services/circle.js';
import { findPublicWish, publicWishImage, publicWishlistRows } from '../services/wishes.js';

export const router = Router();

// La personne elle-même, connectée, peut ouvrir le lien : elle ne doit pas apprendre ce qui est pris.
const isOwn = (req, link) => !!req.user && req.user.id === link.self_user_id;

const wishlistPayload = (req, link) => {
  const own = isOwn(req, link);
  const rows = publicWishlistRows(link.person_id);
  return {
    person: link.person_name,
    from: link.author_name,
    own,
    wishes: own ? rows.map(({ claimed, claimedExternally, ...w }) => w) : rows,
  };
};

router.get('/:token', (req, res) => {
  rateLimit(`wishlist-read:${req.ip}`, 60);
  const link = findPublicWishLink(req.params.token);
  res.json(wishlistPayload(req, link));
});

router.get('/:token/:wish/image', (req, res) => {
  rateLimit(`wishlist-img:${req.ip}`, 120);
  const link = findPublicWishLink(req.params.token);
  const image = publicWishImage(link.person_id, req.params.wish);
  if (!image) throw new HttpError(404, 'Image introuvable.');
  res.set({ 'Content-Type': image.type, 'Cache-Control': 'public, max-age=604800' }).end(Buffer.from(image.data));
});

router.post('/:token/:wish/claim', (req, res) => {
  rateLimit(`wishlist-claim:${req.ip}`, 30);
  const link = findPublicWishLink(req.params.token);
  // Avant de lire le souhait : la réponse « déjà pris » vendrait la mèche.
  if (isOwn(req, link)) throw new HttpError(403, 'C’est ta liste : seuls tes proches peuvent réserver.');
  const idea = findPublicWish(link.person_id, req.params.wish);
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
  res.json(wishlistPayload(req, link));
});
