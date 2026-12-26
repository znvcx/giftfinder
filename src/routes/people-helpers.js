// Helpers et middlewares partagés entre les routeurs liés aux fiches de personnes.
import { HttpError, cleanText } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { access, requireGiver, RELATIONS } from '../services/people.js';

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Identifiant choisi par l'appareil qui envoie, ou null. */
export const refOf = (v) => (UUID.test(String(v ?? '')) ? String(v).toLowerCase() : null);

export function withPerson(router) {
  router.param('id', (req, _res, next, id) => {
    req.person = access(req.user.id, id);
    next();
  });
}

export const giver = (req, _res, next) => {
  requireGiver(req.person);
  next();
};

export const aiLimit = (req) => rateLimit(`ai:${req.user.id}`, 60, 3600_000, 'Beaucoup de demandes à la fois : réessaie dans un moment.');

export const validName = (v) => {
  const name = cleanText(v, 40);
  if (!name) throw new HttpError(400, 'Indique un prénom ou un surnom.');
  return name;
};

export const validRelation = (v) => (Object.hasOwn(RELATIONS, v) ? v : 'autre');

export function validBirthday(v) {
  if (v == null || v === '') return null;
  const m = /^(\d{2})-(\d{2})$/.exec(String(v));
  const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!m || !days[m[1] - 1] || m[2] < 1 || Number(m[2]) > days[m[1] - 1]) throw new HttpError(400, 'Cette date n’existe pas.');
  return v;
}

export function validBirthYear(v) {
  if (v == null || v === '') return null;
  const n = Math.trunc(Number(v));
  const y = new Date().getFullYear();
  if (!Number.isFinite(n) || n < 1900 || n > y) throw new HttpError(400, `Indique une année entre 1900 et ${y}.`);
  return n;
}

export function validIsoDate(v) {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}
