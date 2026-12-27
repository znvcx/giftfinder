// Cadeaux précisément demandés. Ils vivent parmi les idées (on les réserve, on les offre de la même façon),
// avec wished = qui l'a dit : 'self' la personne elle-même, 'others' un proche qui l'a entendu.
//
// La personne relit ses propres demandes, et rien d'autre : ni si quelqu'un s'en occupe, ni si c'est déjà acheté.
import { q, tx, uuid } from '../db/index.js';
import { HttpError, cleanText, criteriaLines, norm } from '../lib/util.js';
import { addBelonging } from './learn.js';
import { deletePhotosFor } from './photos.js';
import { ideaSeen, ownWishWhere } from './people.js';
import { inferLocally } from './clues.js';
import { cleanUrl, looksLikeUrl, parsePrice, readLink, siteOf } from './links.js';

/** Ses propres demandes, telles qu'elle les a écrites. */
export const ownWishes = (p) =>
  q
    .all(`SELECT i.*, w.version AS image FROM ideas i LEFT JOIN wish_images w ON w.idea = i.uuid WHERE i.person_id = ? AND ${ownWishWhere('i')} ORDER BY i.priority DESC, i.created_at DESC, i.rowid DESC`, p.id)
    .map((w) => ({ id: w.uuid, title: w.title, priority: !!w.priority, criteria: criteriaLines(w.criteria_self), ...(w.detail_by === 'self' ? { url: w.url, site: w.site, details: w.details, price: w.price_max, currency: w.currency, image: w.image } : {}) }));

/** Demandes publiques (liste partagée en lecture seule + statut de réservation). */
export function publicWishlistRows(personId) {
  return q
    .all(
      `SELECT i.uuid, i.title, i.priority, i.url, i.site, i.details, i.price_max, i.currency, i.criteria_self, i.detail_by, i.status,
              w.version AS image, c.claimed_at, c.claimer_name
       FROM ideas i
       LEFT JOIN wish_images w ON w.idea = i.uuid
       LEFT JOIN public_wish_claims c ON c.idea = i.uuid
       WHERE i.person_id = ? AND ${ownWishWhere('i')} AND i.status IN ('kept', 'reserved')
       ORDER BY i.priority DESC, i.created_at DESC, i.rowid DESC`,
      personId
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
}

/** Image d'un souhait public (uniquement si ajoutée par la personne elle-même). */
export const publicWishImage = (personId, wishUuid) =>
  q.one(
    `SELECT w.type, w.data FROM wish_images w JOIN ideas i ON i.uuid = w.idea
     WHERE i.uuid = ? AND i.person_id = ? AND ${ownWishWhere('i')} AND i.detail_by = 'self'`,
    String(wishUuid), personId
  );

/** Retrouve un souhait public réservable. */
export const findPublicWish = (personId, wishUuid) =>
  q.one(
    `SELECT i.uuid, i.status FROM ideas i
     WHERE i.uuid = ? AND i.person_id = ? AND ${ownWishWhere('i')} AND i.status IN ('kept', 'reserved')`,
    String(wishUuid), personId
  );

/** Recherche parmi les propres demandes d'une personne (sans rien révéler des proches). */
export const searchOwnWishes = (userId, needle, limit = 15) =>
  q.all(
    `SELECT i.title, p.uuid AS person_id, p.name AS person_name
     FROM ideas i JOIN people p ON p.id = i.person_id
     WHERE p.self_user_id = ? AND ${ownWishWhere('i')}
       AND (instr(fold(i.title), ?) > 0 OR instr(fold(i.criteria_self), ?) > 0 OR (i.detail_by = 'self' AND instr(fold(i.details), ?) > 0))
     ORDER BY i.created_at DESC LIMIT ?`,
    userId, needle, needle, needle, limit
  );

/**
 * Prépare une demande envoyée par le formulaire : une idée vague (title seul) ou un objet précis (url, price).
 * La page du lien est lue si possible ; sinon, la demande s'enregistre avec ce qui a été écrit.
 */
export async function readWish(user, b) {
  const rawTitle = String(b.title ?? '').trim();
  const titleIsUrl = !String(b.url ?? '').trim() && looksLikeUrl(rawTitle);
  const url = cleanUrl(titleIsUrl ? rawTitle : b.url);
  const priceInput = titleIsUrl && !String(b.price ?? '').trim() ? undefined : b.price;
  const price = parsePrice(priceInput ?? '');
  if (price === null && String(priceInput ?? '').trim()) throw new HttpError(400, 'Écris le prix en chiffres, par exemple 24,90.');
  const page = url ? await readLink(user, url).catch(() => null) : null;
  // Prix absent de l'envoi : le formulaire est parti avant la fin de la lecture.
  const found = priceInput === undefined && page?.price != null;
  const currency = String((found ? page.currency : b.currency) || '');
  const title = titleIsUrl ? '' : cleanText(b.title, 140);
  const typedDetails = b.details !== undefined ? cleanText(b.details, 500) : '';
  return {
    title: title || page?.title || '',
    priority: b.priority === true || b.priority === 1 || b.priority === '1' ? 1 : 0,
    criteria: criteriaLines(b.criteria),
    detail: (url || price !== null || typedDetails) && {
      url,
      site: url && siteOf(url),
      details: typedDetails || page?.details || null,
      price: found ? page.price : price,
      currency: /^[A-Z]{3}$/.test(currency) ? currency : user.currency,
      image: page?.image || null,
    },
  };
}

export function saveDetail(p, id, d) {
  if (!d) return;
  q.run('UPDATE ideas SET url = ?, site = ?, details = ?, price_min = ?, price_max = ?, currency = ?, detail_by = ? WHERE uuid = ?', d.url, d.site, d.details, d.price, d.price, d.currency, p.source, id);
  q.run('DELETE FROM wish_images WHERE idea = ?', id);
  if (d.image) q.run('INSERT INTO wish_images (idea, version, type, data) VALUES (?, ?, ?, ?)', id, uuid().slice(0, 8), d.image.type, d.image.data);
}

/** Efface le lien, le prix, la description et l'image enregistrés pour une idée ou une demande. */
export function clearDetail(id, { clearAuthor = false } = {}) {
  q.run(`UPDATE ideas SET url = NULL, site = NULL, details = NULL, price_min = NULL, price_max = NULL${clearAuthor ? ', detail_by = NULL' : ''} WHERE uuid = ?`, id);
  q.run('DELETE FROM wish_images WHERE idea = ?', id);
}

/** Chacun écrit de son côté : les critères d'un proche montreraient à la personne qu'il pense à ce cadeau. */
export function saveCriteria(p, id, lines) {
  q.run(`UPDATE ideas SET ${p.source === 'self' ? 'criteria_self' : 'criteria_others'} = ? WHERE uuid = ?`, lines.join('\n') || null, id);
}

/** Remplace ses critères : sur une de ses demandes, ou pour un proche sur toute idée gardée. */
export function setCriteria(p, id, text) {
  const mine = p.as === 'self' ? ownWishWhere('i') : "i.status IN ('kept', 'reserved')";
  const idea = q.one(`SELECT uuid FROM ideas i WHERE uuid = ? AND person_id = ? AND ${mine} AND ${ideaSeen()}`, String(id), p.id, p.viewer);
  if (!idea) throw new HttpError(404, 'Cadeau introuvable.');
  saveCriteria(p, idea.uuid, criteriaLines(text));
}

/** Image d'une demande, pour qui a le droit de la voir. */
export function wishImage(p, id) {
  const own = p.as === 'self' ? ` AND ${ownWishWhere('i')} AND i.detail_by = 'self'` : '';
  const image = q.one(`SELECT w.type, w.data FROM wish_images w JOIN ideas i ON i.uuid = w.idea WHERE i.uuid = ? AND i.person_id = ? AND ${ideaSeen()}${own}`, String(id), p.id, p.viewer);
  if (!image) throw new HttpError(404, 'Image introuvable.');
  return image;
}

/**
 * Enregistre une demande. Renvoie les goûts qu'elle révèle à première lecture ; l'IA complète ensuite.
 * Redire une de ses demandes avec un lien, un prix ou des critères la précise.
 */
export function addWish(p, user, { title: text, detail, criteria = [], priority = 0 }) {
  const title = cleanText(text, 140).replace(/\s+/g, ' ');
  if (title.length < 2) throw new HttpError(400, detail?.url ? 'Cette page n’a pas pu être lue : écris le nom du cadeau.' : 'Écris le cadeau souhaité.');
  if (looksLikeUrl(title)) throw new HttpError(400, 'Colle plutôt le lien dans « Lien vers l’objet » et écris le nom du cadeau.');
  const same = q.all("SELECT * FROM ideas WHERE person_id = ? AND wished IS NOT NULL AND status IN ('kept', 'reserved') ORDER BY wished = 'others'", p.id).filter((w) => norm(w.title) === norm(title));
  const said = same.find((w) => w.wished === 'self');
  // Un proche précise ce qu'un proche a entendu, jamais ce que la personne a écrit elle-même.
  const known = same.find((w) => !w.withdrawn && w.wished === p.source);
  const precise = detail && known && (p.as === 'self' || !said || said.withdrawn);
  // Les critères de chacun sont à part : un proche peut en ajouter à une demande de la personne.
  const row = precise || p.as === 'self' ? known : same.find((w) => !w.withdrawn);
  if (row && (precise || (criteria.length && !detail))) {
    saveDetail(p, row.uuid, precise && detail);
    const old = p.source === 'self' ? row.criteria_self : row.criteria_others;
    if (criteria.length) saveCriteria(p, row.uuid, criteriaLines([old || '', ...criteria].join('\n')));
    return [];
  }
  if (p.as === 'giver' && same.some((w) => !w.withdrawn)) throw new HttpError(409, 'Ce cadeau est déjà dans les demandes.');
  if (p.as === 'self') {
    if (said && !said.withdrawn) throw new HttpError(409, 'Ce cadeau est déjà dans tes demandes.');
    // Un proche l'avait déjà noté, ou la demande revient : même ligne, sans rien dire de ce qui se prépare.
    if (same[0]) {
      q.run("UPDATE ideas SET wished = 'self', withdrawn = 0, read = 0, author_id = ? WHERE uuid = ?", user.id, same[0].uuid);
      saveDetail(p, same[0].uuid, detail);
      saveCriteria(p, same[0].uuid, criteria);
      return inferLocally(p, user.id, title);
    }
  }
  const mine = q.one('SELECT COUNT(*) AS n FROM ideas WHERE person_id = ? AND wished = ? AND withdrawn = 0', p.id, p.source).n;
  if (mine >= 200) throw new HttpError(400, 'Deux cents demandes au maximum.');
  const id = uuid();
  q.run(
    "INSERT INTO ideas (uuid, person_id, title, search, currency, engine, status, author_id, wished, priority) VALUES (?, ?, ?, ?, ?, 'own', 'kept', ?, ?, ?)",
    id, p.id, title, title, user.currency, user.id, p.source, priority ? 1 : 0
  );
  saveDetail(p, id, detail);
  saveCriteria(p, id, criteria);
  return inferLocally(p, user.id, title);
}

/** Une de ses propres demandes, encore dans sa liste. */
function ownWish(p, id) {
  const w = p.as === 'self' && q.one(`SELECT i.* FROM ideas i WHERE i.uuid = ? AND i.person_id = ? AND ${ownWishWhere('i')}`, String(id), p.id);
  if (!w) throw new HttpError(404, 'Demande introuvable.');
  return w;
}

/** Modifie une de ses demandes : nom, critères, lien et prix. Renvoie les goûts que le nouveau nom révèle. */
export async function editWish(p, user, id, b) {
  const before = ownWish(p, id);
  const mine = before.detail_by === 'self';
  // Lien inchangé : la page n'est pas relue, l'image et la description restent.
  const keep = mine && !!before.url && cleanUrl(b.url) === before.url;
  const { title: text, criteria, detail, priority } = await readWish(user, keep ? { ...b, url: '', price: b.price ?? '' } : b);
  const title = text.replace(/\s+/g, ' ');
  if (title.length < 2) throw new HttpError(400, detail?.url ? 'Cette page n’a pas pu être lue : écris le nom du cadeau.' : 'Écris le cadeau souhaité.');
  if (looksLikeUrl(title)) throw new HttpError(400, 'Colle plutôt le lien dans « Lien vers l’objet » et écris le nom du cadeau.');
  return tx(() => {
    const w = ownWish(p, id); // peut avoir été retirée pendant la lecture de la page
    if (ownWishes(p).some((x) => x.id !== w.uuid && norm(x.title) === norm(title))) throw new HttpError(409, 'Ce cadeau est déjà dans tes demandes.');
    if (b.priority !== undefined) q.run('UPDATE ideas SET priority = ? WHERE uuid = ?', priority ? 1 : 0, w.uuid);
    if (keep) {
      const details = b.details !== undefined ? (cleanText(b.details, 500) || null) : before.details;
      q.run('UPDATE ideas SET price_min = ?, price_max = ?, currency = ?, details = ? WHERE uuid = ?', detail?.price ?? null, detail?.price ?? null, detail?.currency || w.currency, details, w.uuid);
    } else if (detail) saveDetail(p, w.uuid, detail);
    // Champs vidés : seulement les siens. Le lien trouvé par un proche reste, sans qu'elle le sache.
    else if (w.detail_by === 'self') clearDetail(w.uuid, { clearAuthor: true });
    saveCriteria(p, w.uuid, criteria);
    if (title === w.title) return [];
    q.run('UPDATE ideas SET title = ?, search = ?, read = 0 WHERE uuid = ?', title, title, w.uuid);
    return inferLocally(p, user.id, title);
  });
}

/** Retire une de ses demandes. Un proche qui s'en occupe la garde sous les yeux, signalée comme retirée. */
export function dropWish(p, user, id, have) {
  const w = ownWish(p, id);
  tx(() => {
    if (w.status === 'reserved' || w.status === 'given') q.run('UPDATE ideas SET withdrawn = 1 WHERE uuid = ?', w.uuid);
    else {
      q.run('DELETE FROM ideas WHERE uuid = ?', w.uuid);
      deletePhotosFor(p.id, 'idea', w.uuid);
    }
    if (have) addBelonging(p, user.id, w.title, null, { read: !!w.read });
  });
}
