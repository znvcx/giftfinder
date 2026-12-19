// Compression et envoi des photos jointes (notes, idées, objets possédés).
import { api } from './api.js';
import { esc, icon, dialog, toast } from './ui.js';

const MAX_DIM = 1280;
const MIN_DIM = 640;
const TARGET_BYTES = 220 * 1024;
const MAX_BYTES = 512 * 1024;
const MAX_INPUT_BYTES = 25 * 1024 * 1024;
// Formats matriciels uniquement : le SVG (qui peut contenir du code) est explicitement refusé.
const ALLOWED_INPUT = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/heic', 'image/heif', 'image/gif']);

const approxBytes = (dataUrl) => {
  const comma = dataUrl.indexOf(',');
  return comma < 0 ? dataUrl.length : Math.floor((dataUrl.length - comma - 1) * 0.75);
};

async function decodeBitmap(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return createImageBitmap(file);
  }
}

function encodeCanvas(canvas, quality) {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp;base64,')) return webp;
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Réduit, compresse et ré-encode une image dans le navigateur :
 * - WebP prioritaire (plus léger que JPEG à qualité équivalente), repli JPEG si non supporté ;
 * - redessin sur canvas pour supprimer toutes les métadonnées (EXIF, GPS, XMP, commentaires) ;
 * - baisse progressive de la qualité puis des dimensions jusqu'à rester très légère.
 */
export async function compressImage(file) {
  if (!file || !ALLOWED_INPUT.has(file.type)) {
    throw new Error('Format non pris en charge. Choisis une image JPEG, PNG, WebP ou HEIC.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Ce fichier est trop volumineux (25 Mo maximum avant compression).');
  }
  const bitmap = await decodeBitmap(file);
  let best = '';
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    if (!longest) throw new Error('Image invalide.');
    let maxDim = Math.min(MAX_DIM, longest);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    while (maxDim >= MIN_DIM || maxDim === Math.min(MAX_DIM, longest)) {
      const scale = Math.min(1, maxDim / longest);
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);

      for (const quality of [0.82, 0.72, 0.62, 0.52, 0.42]) {
        const candidate = encodeCanvas(canvas, quality);
        best = candidate;
        if (approxBytes(candidate) <= TARGET_BYTES) return candidate;
      }

      if (maxDim <= MIN_DIM) break;
      maxDim = Math.max(MIN_DIM, Math.round(maxDim * 0.8));
    }
  } finally {
    bitmap.close?.();
  }
  if (approxBytes(best) > MAX_BYTES) {
    throw new Error('Cette image reste trop lourde après compression.');
  }
  return best;
}

export async function uploadPhoto(personId, ownerKind, ownerId, file) {
  const dataUrl = await compressImage(file);
  // Le nom de fichier d'origine n'est jamais envoyé au serveur.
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
  input.accept = 'image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif';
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
