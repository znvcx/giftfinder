export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Minuscule, sans accents : pour comparer des mots entre eux. */
export const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();

/** Pour chercher un texte dans un autre : comme norm, avec les apostrophes et ligatures écrites au clavier. */
export const fold = (s) => norm(s).replace(/’/g, "'").replace(/œ/g, 'oe').replace(/æ/g, 'ae');

export const jsonParse = (s, fallback) => {
  try {
    return s == null ? fallback : JSON.parse(s);
  } catch {
    return fallback;
  }
};

/** « de » devant un groupe de mots : « d’un voyage », « du marathon », « des oiseaux ». */
export const ofThing = (text) =>
  /^les /.test(text) ? `des ${text.slice(4)}` : /^le /.test(text) ? `du ${text.slice(3)}` : /^[aeiouyàâäéèêëîïôöùûüœ]/i.test(text) ? `d’${text}` : `de ${text}`;

export const truncate = (s, n) => (s && s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s || '');

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/** Texte libre venu du client : chaîne, sans caractères de contrôle, bornée. */
export const cleanText = (v, max = 500) =>
  String(v ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);

/** Critères d'un cadeau, un par ligne : sans tiret de liste, ligne vide ni doublon. */
export const criteriaLines = (v) => {
  const lines = cleanText(v, 4000).split(/\r?\n/).map((l) => cleanText(l.replace(/^\s*[-–•*](?:\s+|$)/, ''), 160)).filter(Boolean);
  return lines.filter((l, i) => lines.findIndex((x) => norm(x) === norm(l)) === i).slice(0, 12);
};

/** Mot banni de l'application : s'il vient d'une IA, il est remplacé, conjugaison comprise (même terminaison). */
export const plainWords = (s) => String(s ?? '').replace(/(?<!\p{L})([Aa])dor(?!abl|ation|ateur|atrice)(?=\p{L})/gu, '$1im');

/** Texte utilisateur pour un prompt encadré par """ : sans sauts de ligne ni """. */
export const promptText = (v, max = 1200) =>
  cleanText(String(v ?? '').replace(/[\r\n]+/g, ' '), max).replace(/"{3,}/g, "'''");

/** Exécute des tâches asynchrones avec au plus `limit` en parallèle ; garde l'ordre des résultats. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try {
        out[k] = await fn(items[k], k);
      } catch (err) {
        out[k] = err instanceof Error ? err : new Error(String(err));
      }
    }
  });
  await Promise.all(workers);
  return out;
}
