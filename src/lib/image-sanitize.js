// Nettoyage binaire des images (JPEG, PNG, WebP) :
// - vérifie la signature et la structure réelle du fichier,
// - supprime les métadonnées (EXIF, GPS, XMP, ICC, commentaires, chunks texte),
// - tronque tout octet ajouté après la fin de l'image (polyglottes / scripts cachés).
import { HttpError } from './util.js';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Format réel d'une image, lu dans ses premiers octets. */
export function detectImageType(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const EXT_FOR = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const extForImage = (mime) => EXT_FOR[mime] || 'bin';

function stripJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new HttpError(400, 'Image JPEG invalide.');
  }
  const parts = [buf.subarray(0, 2)]; // SOI
  let pos = 2;
  let sawSos = false;

  while (pos + 1 < buf.length) {
    if (buf[pos] !== 0xff) throw new HttpError(400, 'Image JPEG mal formée.');
    // Saute les octets de remplissage 0xFF.
    while (pos < buf.length && buf[pos] === 0xff) pos++;
    if (pos >= buf.length) break;
    const marker = buf[pos++];

    // Marqueurs sans longueur : TEM (0x01) et RST0-RST7 (0xD0-0xD7).
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (marker === 0xd9) {
      parts.push(Buffer.from([0xff, 0xd9]));
      break;
    }
    if (pos + 2 > buf.length) throw new HttpError(400, 'Image JPEG tronquée.');
    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2 || pos + segLen > buf.length) throw new HttpError(400, 'Image JPEG tronquée.');

    const segStart = pos - 2;
    const segEnd = pos + segLen;
    pos = segEnd;

    if (marker === 0xda) {
      // Début du flux d'image (SOS) : on copie jusqu'au dernier EOI valide dans la suite, sans rien garder après.
      sawSos = true;
      parts.push(buf.subarray(segStart, segEnd));
      let eoi = -1;
      for (let i = segEnd; i + 1 < buf.length; i++) {
        if (buf[i] === 0xff && buf[i + 1] === 0xd9) {
          eoi = i + 2;
          break;
        }
      }
      if (eoi < 0) throw new HttpError(400, 'Image JPEG tronquée (fin manquante).');
      parts.push(buf.subarray(segEnd, eoi));
      return Buffer.concat(parts);
    }

    // Supprime APP1-APP15 (EXIF, GPS, XMP, ICC, IPTC, Photoshop, Adobe) et COM (commentaires).
    if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) continue;
    parts.push(buf.subarray(segStart, segEnd));
  }

  if (!sawSos) throw new HttpError(400, 'Image JPEG invalide (données manquantes).');
  return Buffer.concat(parts);
}

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB']);

function stripPng(buf) {
  const sig = buf.subarray(0, 8);
  const parts = [sig];
  let pos = 8;
  let sawIhdr = false;
  let sawIdat = false;
  let sawIend = false;

  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const end = pos + 12 + len;
    if (end > buf.length) throw new HttpError(400, 'Image PNG tronquée.');

    if (type === 'IHDR') {
      if (sawIhdr || pos !== 8 || len !== 13) throw new HttpError(400, 'Image PNG invalide.');
      sawIhdr = true;
    } else if (!sawIhdr) {
      throw new HttpError(400, 'Image PNG invalide (IHDR manquant).');
    }

    if (type === 'IDAT') sawIdat = true;
    if (PNG_KEEP.has(type)) parts.push(buf.subarray(pos, end));
    pos = end;

    if (type === 'IEND') {
      sawIend = true;
      break; // Ignore tout octet ajouté après IEND.
    }
  }

  if (!sawIhdr || !sawIdat || !sawIend) throw new HttpError(400, 'Image PNG invalide ou incomplète.');
  return Buffer.concat(parts);
}

const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH']);

function stripWebp(buf) {
  if (buf.length < 16) throw new HttpError(400, 'Image WebP invalide.');
  const riffSize = buf.readUInt32LE(4);
  const limit = Math.min(buf.length, 8 + riffSize);
  if (limit < 12) throw new HttpError(400, 'Image WebP invalide.');

  const chunks = [];
  let pos = 12;
  let sawImage = false;

  while (pos + 8 <= limit) {
    const fourcc = buf.toString('latin1', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const padded = size + (size % 2);
    const end = pos + 8 + padded;
    if (pos + 8 + size > limit) throw new HttpError(400, 'Image WebP tronquée.');

    if (fourcc === 'VP8 ' || fourcc === 'VP8L') sawImage = true;
    if (WEBP_KEEP.has(fourcc)) {
      const slice = Buffer.from(buf.subarray(pos, Math.min(end, buf.length)));
      // VP8X : efface les bits ICC (0x20), EXIF (0x08) et XMP (0x04) puisqu'on supprime ces chunks.
      if (fourcc === 'VP8X' && size >= 10) slice[8] &= ~(0x20 | 0x08 | 0x04);
      // Assure un padding pair conforme RIFF.
      if (slice.length < 8 + padded) {
        chunks.push(Buffer.concat([slice, Buffer.alloc(8 + padded - slice.length)]));
      } else {
        chunks.push(slice);
      }
    }
    pos = end;
  }

  if (!sawImage) throw new HttpError(400, 'Image WebP invalide (données manquantes).');
  const payload = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(4 + payload.length, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, payload]);
}

/**
 * Valide le format réel (JPEG, PNG ou WebP), supprime les métadonnées et tronque les données superflues.
 * Renvoie { type, data }.
 */
export function sanitizeImage(buf, declaredType = null) {
  const type = detectImageType(buf);
  if (!type || !ALLOWED.has(type)) {
    throw new HttpError(400, 'Le contenu du fichier ne correspond pas à une image JPEG, PNG ou WebP valide.');
  }
  if (declaredType && declaredType !== type) {
    throw new HttpError(400, 'Le type déclaré ne correspond pas au contenu réel de l’image.');
  }
  const data = type === 'image/jpeg' ? stripJpeg(buf) : type === 'image/png' ? stripPng(buf) : stripWebp(buf);
  return { type, data };
}
