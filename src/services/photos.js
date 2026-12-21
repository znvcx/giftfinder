// Photos jointes aux notes, idées ou objets possédés.
// Isolées par source ('self' vs 'others') pour que les surprises restent secrètes.
import { q, uuid } from '../db/index.js';
import { ideaSeen } from './people.js';
import { HttpError } from '../lib/util.js';
import { sanitizeImage, extForImage } from '../lib/image-sanitize.js';

const MAX_BYTES = 512 * 1024; // 512 Ko maximum après compression côté navigateur
const OWNERS = new Set(['note', 'idea', 'belonging']);

function checkOwner(p, kind, ownerId) {
  if (!OWNERS.has(kind)) throw new HttpError(400, 'Type de pièce jointe inconnu.');
  const id = String(ownerId || '');
  if (kind === 'note') {
    const r = q.one(`SELECT uuid FROM notes WHERE uuid = ? AND person_id = ?${p.as === 'self' ? " AND source = 'self'" : ''}`, id, p.id);
    if (!r) throw new HttpError(404, 'Note introuvable.');
  } else if (kind === 'belonging') {
    const r = q.one(`SELECT uuid FROM belongings WHERE uuid = ? AND person_id = ?${p.as === 'self' ? " AND source = 'self'" : ''}`, id, p.id);
    if (!r) throw new HttpError(404, 'Objet introuvable.');
  } else {
    const r = q.one(`SELECT uuid FROM ideas i WHERE uuid = ? AND person_id = ? AND ${ideaSeen()}${p.as === 'self' ? " AND wished = 'self' AND withdrawn = 0" : ''}`, id, p.id, p.viewer);
    if (!r) throw new HttpError(404, 'Idée introuvable.');
  }
}

export function addPhoto(p, userId, { ownerKind, ownerId, dataUrl }) {
  checkOwner(p, ownerKind, ownerId);
  const count = q.one('SELECT COUNT(*) AS n FROM photos WHERE owner_kind = ? AND owner_id = ?', ownerKind, String(ownerId)).n;
  if (count >= 4) throw new HttpError(400, 'Quatre photos au maximum par élément.');
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new HttpError(400, 'Format d’image non pris en charge (JPEG, PNG ou WebP).');
  const raw = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!raw.length || raw.length > MAX_BYTES) throw new HttpError(400, 'Image trop lourde (512 Ko maximum).');
  // Vérifie le format réel, supprime métadonnées (EXIF, GPS, XMP, ICC, commentaires) et octets ajoutés en fin de fichier.
  const { type, data } = sanitizeImage(raw, m[1]);
  if (!data.length || data.length > MAX_BYTES) throw new HttpError(400, 'Image trop lourde (512 Ko maximum).');
  // Identifiant aléatoire : aucun nom de fichier d'origine n'est reçu ni conservé.
  const id = uuid();
  q.run(
    'INSERT INTO photos (uuid, person_id, owner_kind, owner_id, source, type, data, author_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, p.id, ownerKind, String(ownerId), p.source, type, data, userId
  );
  return { id, type };
}

export function photosFor(p, ownerKind, ownerId) {
  return q
    .all(
      `SELECT uuid, type FROM photos WHERE person_id = ? AND owner_kind = ? AND owner_id = ?${p.as === 'self' ? " AND source = 'self'" : ''} ORDER BY created_at`,
      p.id, ownerKind, String(ownerId)
    )
    .map((r) => ({ id: r.uuid, type: r.type }));
}

export function photosByOwner(p, ownerKind) {
  const map = new Map();
  const rows = q.all(
    `SELECT uuid, owner_id, type FROM photos WHERE person_id = ? AND owner_kind = ?${p.as === 'self' ? " AND source = 'self'" : ''} ORDER BY created_at`,
    p.id, ownerKind
  );
  for (const r of rows) {
    let list = map.get(r.owner_id);
    if (!list) {
      list = [];
      map.set(r.owner_id, list);
    }
    list.push({ id: r.uuid, type: r.type });
  }
  return map;
}

export function getPhoto(p, photoId) {
  const row = q.one(
    `SELECT uuid, type, data FROM photos WHERE uuid = ? AND person_id = ? AND NOT (owner_kind = 'idea' AND EXISTS (SELECT 1 FROM ideas i WHERE i.uuid = owner_id AND NOT ${ideaSeen()}))${p.as === 'self' ? " AND source = 'self'" : ''}`,
    String(photoId), p.id, p.viewer
  );
  if (!row) throw new HttpError(404, 'Photo introuvable.');
  return { ...row, filename: `${row.uuid}.${extForImage(row.type)}` };
}

export function deletePhoto(p, userId, photoId) {
  const row = q.one(`SELECT uuid, author_id, source FROM photos WHERE uuid = ? AND person_id = ? AND NOT (owner_kind = 'idea' AND EXISTS (SELECT 1 FROM ideas i WHERE i.uuid = owner_id AND NOT ${ideaSeen()}))`, String(photoId), p.id, p.viewer);
  if (!row) throw new HttpError(404, 'Photo introuvable.');
  if (p.as === 'self' && row.source !== 'self') throw new HttpError(404, 'Photo introuvable.');
  if (row.author_id !== userId && p.as !== 'giver') throw new HttpError(403, 'Tu ne peux pas supprimer cette photo.');
  q.run('DELETE FROM photos WHERE uuid = ?', row.uuid);
}
