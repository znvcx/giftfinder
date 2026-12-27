// Validation partagée entre le serveur (src/config/schema.js) et l'interface d'administration.
// Module pur sans dépendance Node ni DOM.
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHttpUrl(val) {
  try {
    const u = new URL(val);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Valide et normalise une valeur pour un champ du schéma.
 * Renvoie { ok: true, value } ou { ok: false, error }.
 */
export function validateField(field, raw) {
  if (!field) return { ok: false, error: 'Paramètre inconnu.' };

  if (field.type === 'boolean') {
    if (typeof raw === 'boolean') return { ok: true, value: raw };
    if (raw === 1 || raw === '1' || raw === 'true' || raw === 'on') return { ok: true, value: true };
    if (raw === 0 || raw === '0' || raw === 'false' || raw === 'off' || raw === '') return { ok: true, value: false };
    return { ok: false, error: `${field.label} : valeur booléenne attendue.` };
  }

  if (field.type === 'number') {
    const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
    if (!Number.isFinite(n)) return { ok: false, error: `${field.label} : nombre valide attendu.` };
    const value = field.integer ? Math.round(n) : Math.round(n * 100) / 100;
    if (field.min !== undefined && value < field.min) return { ok: false, error: `${field.label} : minimum ${field.min}.` };
    if (field.max !== undefined && value > field.max) return { ok: false, error: `${field.label} : maximum ${field.max}.` };
    return { ok: true, value };
  }

  if (field.type === 'color') {
    const s = String(raw ?? '').trim();
    if (!HEX_RE.test(s)) return { ok: false, error: `${field.label} : couleur hexadécimale attendue (ex. #efbf77).` };
    return { ok: true, value: s.toLowerCase() };
  }

  if (field.type === 'select') {
    const s = String(raw ?? '');
    if (!field.options.some((o) => o.value === s)) return { ok: false, error: `${field.label} : option non reconnue.` };
    return { ok: true, value: s };
  }

  if (field.type === 'url') {
    const s = String(raw ?? '').trim();
    if (!s) return field.allowEmpty ? { ok: true, value: '' } : { ok: false, error: `${field.label} : URL requise.` };
    if (field.maxLength && s.length > field.maxLength) return { ok: false, error: `${field.label} : trop longue (max ${field.maxLength} caractères).` };
    if (!isValidHttpUrl(s)) return { ok: false, error: `${field.label} : doit commencer par http:// ou https://.` };
    return { ok: true, value: s };
  }

  if (field.type === 'list') {
    const arr = Array.isArray(raw)
      ? raw
      : typeof raw === 'string'
        ? raw.split(/[\n,;]+/)
        : null;
    if (!arr) return { ok: false, error: `${field.label} : liste attendue.` };
    const maxLen = field.itemMaxLength || 40;
    const cleaned = [];
    const seen = new Set();
    for (const item of arr) {
      let s = String(item ?? '').trim().slice(0, maxLen);
      if (field.uppercase) s = s.toUpperCase();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      cleaned.push(s);
      if (field.maxItems && cleaned.length >= field.maxItems) break;
    }
    if (!cleaned.length && field.default.length > 0) return { ok: false, error: `${field.label} : au moins un élément requis.` };
    return { ok: true, value: cleaned };
  }

  if (field.type === 'secret') {
    const s = String(raw ?? '');
    if (field.maxLength && s.length > field.maxLength) return { ok: false, error: `${field.label} : trop long (max ${field.maxLength} caractères).` };
    return { ok: true, value: s };
  }

  // string | text
  const s = String(raw ?? '')
    .replace(field.type === 'text' ? /[\x00-\x08\x0b\x0c\x0e-\x1f]/g : /[\x00-\x1f]/g, '')
    .trim();
  if (field.minLength && s.length < field.minLength) return { ok: false, error: `${field.label} : ne peut pas être vide.` };
  if (field.maxLength && s.length > field.maxLength) return { ok: false, error: `${field.label} : maximum ${field.maxLength} caractères.` };
  const value = field.lowercase ? s.toLowerCase() : s;
  if (value && field.pattern && !new RegExp(field.pattern).test(value)) return { ok: false, error: `${field.label} : ${field.patternError || 'format invalide.'}` };
  return { ok: true, value };
}
