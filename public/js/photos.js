// Compression et envoi des photos jointes (notes, idées, objets possédés).
import { api } from './api.js';
import { esc, icon, dialog, toast } from './ui.js';

const MAX_DIM = 1024;
const MAX_BYTES = 512 * 1024;

/** Réduit et compresse une image choisie par l'utilisateur pour qu'elle reste légère. */
export async function compressImage(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Choisis un fichier image.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  let quality = 0.82;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length * 0.75 > MAX_BYTES && quality > 0.35) {
    quality -= 0.15;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length * 0.75 > MAX_BYTES) throw new Error('Cette image reste trop lourde après compression.');
  return dataUrl;
}

export async function uploadPhoto(personId, ownerKind, ownerId, file) {
  const dataUrl = await compressImage(file);
  const { photo } = await api.post(`/people/${personId}/photos`, { ownerKind, ownerId, dataUrl });
  return photo;
}

export function photoStrip(personId, photos = [], { removable = false } = {}) {
  if (!photos?.length) return '';
  return `<div class="photo-strip">${photos
    .map(
      (ph) => `<span class="photo-thumb" data-photo="${esc(ph.id)}"><button type="button" class="photo-open" data-photo-open="${esc(ph.id)}" aria-label="Voir la photo"><img src="api/people/${esc(personId)}/photos/${esc(ph.id)}" alt="" loading="lazy"></button>${removable ? `<button type="button" class="photo-del" data-photo-del="${esc(ph.id)}" aria-label="Supprimer la photo">${icon('x')}</button>` : ''}</span>`
    )
    .join('')}</div>`;
}

export function openPhoto(personId, photoId) {
  dialog(`<div class="photo-full"><img src="api/people/${esc(personId)}/photos/${esc(photoId)}" alt=""></div>`, 'Photo');
}

export function pickPhoto(onFile) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      await onFile(file);
    } catch (err) {
      toast(err.message, { kind: 'error' });
    }
  });
  input.click();
}
