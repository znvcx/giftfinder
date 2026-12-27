// Les personnes à qui offrir : accès, profil de goûts, estimation de l'âge.
//
// Règle qui protège les surprises : la personne elle-même (as = 'self') ne voit que ce qu'elle a écrit.
// Ce que notent ses proches (source = 'others'), et toutes les idées de cadeaux, ne lui sont jamais envoyés.
import { q } from '../db/index.js';
import { HttpError } from '../lib/util.js';
import { TOPICS, pathOf } from '../data/taxonomy.js';

export const RELATIONS = {
  conjoint: 'Ma moitié',
  enfant: 'Mon enfant',
  parent: 'Mon parent',
  fratrie: 'Frère ou sœur',
  'petit-enfant': 'Petit-enfant',
  'grand-parent': 'Grand-parent',
  famille: 'Famille',
  ami: 'Ami ou amie',
  collegue: 'Collègue',
  autre: 'Autre',
};
// Ce que l'IA reçoit à la place du nom.
export const RELATION_HINT = { conjoint: 'conjoint ou conjointe', enfant: 'fils ou fille', parent: 'père ou mère', fratrie: 'frère ou sœur', 'petit-enfant': 'petit-enfant', 'grand-parent': 'grand-parent', famille: 'membre de la famille', ami: 'ami ou amie', collegue: 'collègue', autre: 'proche' };

/**
 * Poids d'un goût selon la proximité avec la personne :
 * soi-même au maximum, puis le cercle proche, et de moins en moins en s'éloignant.
 */
export const RELATION_WEIGHT = {
  conjoint: 0.9,
  enfant: 0.85,
  parent: 0.85,
  fratrie: 0.7,
  'grand-parent': 0.55,
  'petit-enfant': 0.55,
  famille: 0.45,
  ami: 0.4,
  collegue: 0.3,
  autre: 0.2,
};

/** Délai (en jours) au-delà duquel un centre d'intérêt est considéré ancien et mérite d'être revalidé. */
export const STALE_DAYS = 180;
/** Demi-vie (en jours) de la pondération temporelle : au bout d'un an, le poids est réduit de moitié. */
export const HALF_LIFE_DAYS = 365;
/** Plancher de pondération temporelle : un goût ancien garde une trace tant qu'il n'a pas été retiré. */
export const MIN_FRESHNESS = 0.2;

/** Âge d'un centre d'intérêt en jours depuis sa dernière validation. */
export function interestAgeDays(updatedAt, nowMs = Date.now()) {
  if (!updatedAt) return 0;
  const iso = String(updatedAt).includes('T') ? String(updatedAt) : `${String(updatedAt).replace(' ', 'T')}Z`;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 0;
  return Math.max(0, (nowMs - ts) / 86_400_000);
}

/** Facteur de fraîcheur entre MIN_FRESHNESS (0.2) et 1 (100 %). */
export function freshnessWeight(updatedAt, nowMs = Date.now()) {
  const days = interestAgeDays(updatedAt, nowMs);
  if (days <= 1) return 1;
  return Math.max(MIN_FRESHNESS, 0.5 ** (days / HALF_LIFE_DAYS));
}

export const tasteWeight = (source, relation, updatedAt = null, nowMs = Date.now()) => {
  const base = source === 'self' ? 1 : RELATION_WEIGHT[relation] ?? RELATION_WEIGHT.autre;
  return updatedAt ? base * freshnessWeight(updatedAt, nowMs) : base;
};

/** Condition SQL : une demande écrite par la personne elle-même et toujours dans sa liste. */
export const ownWishWhere = (i = 'i') => `(${i}.wished = 'self' AND ${i}.withdrawn = 0)`;

/** Condition SQL : une idée/demande visible par les proches (hors brouillons non retenus et demandes retirées non réservées). */
export const giverIdeaVisible = (i = 'i') =>
  `((${i}.status IN ('kept', 'reserved', 'given') AND NOT (${i}.withdrawn = 1 AND ${i}.status = 'kept')) OR (${i}.status = 'new' AND ${i}.author_id = ?))`;

/**
 * Condition SQL : l'idée (table ou alias `i`) se montre à ce compte. Un seul paramètre, l'identifiant du compte ;
 * sans lui, une idée secrète reste cachée.
 */
export const ideaSeen = (i = 'i') =>
  `(${i}.restricted = 0 OR ? IN (SELECT ${i}.author_id UNION ALL SELECT ${i}.holder_id
     UNION ALL SELECT user_id FROM idea_viewers WHERE idea = ${i}.uuid
     UNION ALL SELECT user_id FROM gift_shares WHERE idea = ${i}.uuid))`;

/** Retrouve une personne et le rôle du compte auprès d'elle ; 404 si elle ne lui est pas accessible. */
export function access(userId, personUuid) {
  const p = q.one('SELECT * FROM people WHERE uuid = ?', String(personUuid));
  if (p?.self_user_id === userId) return { ...p, as: 'self', source: 'self', relation: null, role: 'self', viewer: userId };
  const m = p && q.one('SELECT * FROM members WHERE person_id = ? AND user_id = ?', p.id, userId);
  if (!m) throw new HttpError(404, "Ce profil n'existe pas, ou tu n'y as pas accès.");
  return { ...p, as: 'giver', source: 'others', relation: m.relation, role: m.role, pinned: !!m.pinned, viewer: userId };
}

export function requireGiver(p) {
  if (p.as !== 'giver') throw new HttpError(403, 'Cette page garde des surprises : elle est réservée à tes proches.');
  return p;
}

/**
 * Goûts retenus : Map(id → { id, label, path, root, level, source, custom }).
 * Quand la personne et un proche ne disent pas la même chose, la personne a raison.
 */
function buildTastes(customRows, interestRows, nowMs = Date.now()) {
  const customs = new Map(customRows.map((c) => [`c:${c.uuid}`, c]));
  const out = new Map();
  for (const r of interestRows) {
    const c = customs.get(r.topic);
    const node = TOPICS.get(c ? c.parent : r.topic);
    if (!node) continue;
    const relation = r.source === 'self' ? null : r.relation || 'autre';
    const ageDays = Math.floor(interestAgeDays(r.updated_at, nowMs));
    const freshness = freshnessWeight(r.updated_at, nowMs);
    out.set(r.topic, {
      id: r.topic,
      label: c ? c.label : node.label,
      path: c ? [...pathOf(node.id), c.label] : pathOf(node.id),
      root: node.root,
      parent: c ? c.parent : node.parent,
      depth: c ? node.depth + 1 : node.depth,
      age: c ? null : node.age,
      level: r.level,
      source: r.source,
      relation,
      weight: tasteWeight(r.source, relation, r.updated_at, nowMs),
      freshness,
      ageDays,
      updatedAt: r.updated_at,
      stale: ageDays >= STALE_DAYS,
      custom: !!c,
    });
  }
  return out;
}

export function tastes(p) {
  const only = p.as === 'self' ? " AND i.source = 'self'" : '';
  const customsOnly = p.as === 'self' ? " AND source = 'self'" : '';
  const customRows = q.all(`SELECT * FROM custom_topics WHERE person_id = ?${customsOnly}`, p.id);
  const interestRows = q.all(
    `SELECT i.topic, i.source, i.level, i.updated_at, m.relation
     FROM interests i
     LEFT JOIN members m ON m.person_id = i.person_id AND m.user_id = i.author_id
     WHERE i.person_id = ?${only}
     ORDER BY i.source = 'self'`,
    p.id
  );
  return buildTastes(customRows, interestRows);
}

/** Poids des goûts par grande famille : c'est ce qui imprime le papier cadeau. */
export function motifs(t) {
  const out = {};
  for (const x of t.values()) if (x.level > 0) out[x.root] = (out[x.root] || 0) + x.level * (x.weight ?? 1);
  return out;
}

// ---------------------------------------------------------------- âge estimé, jamais demandé

const BANDS = [[2, 4], [5, 7], [8, 10], [11, 13], [14, 17], [18, 25], [26, 39], [40, 59], [60, 99]];
const ADULT = new Set(['conjoint', 'parent', 'grand-parent', 'collegue']);
const YOUNG = new Set(['petit-enfant', 'enfant']);

function prior(relations) {
  return BANDS.map(([lo]) => {
    let w = 1;
    for (const r of relations) {
      if (ADULT.has(r)) w *= lo < 18 ? 0.01 : 1;
      if (YOUNG.has(r)) w *= lo < 18 ? 1 : 0.35;
      if (r === 'grand-parent') w *= lo < 40 ? 0.05 : 1;
    }
    return w;
  });
}

/** À quel point un goût fréquent entre lo et hi va avec une tranche d'âge (1 = tout à fait). */
function fit([lo, hi], [a, b]) {
  const mid = (a + Math.min(b, 75)) / 2;
  if (mid >= lo && mid <= hi) {
    const edge = Math.min(mid - lo, hi - mid) / Math.max(1, (hi - lo) / 2);
    return 0.75 + 0.25 * Math.min(1, edge * 2);
  }
  // L'écart compte en proportion : trois ans d'écart, c'est beaucoup à 5 ans et peu à 50.
  const gap = mid < lo ? Math.log(lo / mid) : Math.log(mid / hi);
  return Math.max(0.12, 0.6 * Math.exp(-2.2 * gap));
}

/**
 * Estime une tranche d'âge d'après les goûts. Un goût précis compte, pas les branches qui le contiennent.
 * shift : correction donnée par un proche (« plus jeune », « plus âgé »), en nombre de tranches.
 */
export function estimateAge(t, relations = [], shift = 0) {
  const liked = [...t.values()].filter((x) => x.level > 0);
  const parents = new Set(liked.map((x) => x.parent));
  const clues = liked.filter((x) => x.age && !parents.has(x.id));
  let w = prior(relations);
  for (const c of clues) w = w.map((v, i) => v * fit(c.age, BANDS[i]) ** ((c.level === 2 ? 1.25 : 1) * (c.weight ?? 1)));
  if (shift) {
    // La correction déplace tout, sans jamais sortir des tranches connues.
    const best = w.indexOf(Math.max(...w));
    const by = Math.max(-best, Math.min(BANDS.length - 1 - best, shift));
    w = w.map((_, i) => w[i - by] ?? 0);
  }
  const total = w.reduce((a, b) => a + b, 0) || 1;
  w = w.map((v) => v / total);
  // Plus petite suite de tranches autour de la plus probable qui réunit 60 % des chances.
  let lo = w.indexOf(Math.max(...w));
  let hi = lo;
  let mass = w[lo];
  while (mass < 0.6 && (lo > 0 || hi < w.length - 1)) {
    if ((w[lo - 1] ?? -1) >= (w[hi + 1] ?? -1)) mass += w[--lo];
    else mass += w[++hi];
  }
  const sharp = clues.filter((c) => c.age[1] - c.age[0] <= 62);
  const [from, to] = [BANDS[lo][0], BANDS[hi][1]];
  const adult = w.slice(5).reduce((a, b) => a + b, 0);
  const known = shift !== 0 || (sharp.length >= 3 && hi - lo <= 3);
  return {
    known,
    from,
    to,
    label: !known ? null : to >= 99 ? `${from} ans et plus` : `entre ${from} et ${to} ans`,
    clues: sharp.sort((a, b) => a.age[1] - a.age[0] - (b.age[1] - b.age[0])).slice(0, 4).map((c) => c.label),
    adultOk: adult >= 0.9 && (known || relations.some((r) => ADULT.has(r))),
  };
}

export const relationsOf = (personId) => q.all('SELECT relation FROM members WHERE person_id = ?', personId).map((r) => r.relation);
export function ageOf(p, t = tastes(p), relations = null) {
  if (p.as === 'giver' && p.birth_year) {
    const now = new Date();
    let age = now.getFullYear() - p.birth_year;
    if (p.birthday) {
      const [m, d] = p.birthday.split('-').map(Number);
      const hadBirthday = (now.getMonth() + 1 > m) || (now.getMonth() + 1 === m && now.getDate() >= d);
      if (!hadBirthday) age -= 1;
    }
    age = Math.max(0, Math.min(125, age));
    return {
      known: true,
      exact: true,
      from: age,
      to: age,
      label: `${age} ans`,
      clues: ['année de naissance renseignée'],
      adultOk: age >= 18,
    };
  }
  return estimateAge(t, p.as === 'self' ? [] : (relations ?? relationsOf(p.id)), p.as === 'self' ? 0 : p.age_shift);
}

// ---------------------------------------------------------------- occasions

export function daysUntil(mmdd, today = new Date()) {
  const [m, d] = mmdd.split('-').map(Number);
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  let t = Date.UTC(today.getFullYear(), m - 1, d);
  if (t < t0) t = Date.UTC(today.getFullYear() + 1, m - 1, d);
  return Math.round((t - t0) / 86_400_000);
}

const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
const todayUTC = (today = new Date()) => Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
/** Jours restants avant une date AAAA-MM-JJ ; négatif si elle est passée. */
export const daysTo = (iso, today) => Math.round((Date.parse(iso) - todayUTC(today)) / 86_400_000);
/** Une fête reste proposée un mois après sa date : on offre parfois en retard, et on note après coup. */
export const GRACE = 30;

/** Les fêtes d'une personne, de la plus proche à la plus lointaine : { event, kind, on, in }. past : aussi celles du mois écoulé. */
export function eventsOf(p, { past = false, today = new Date() } = {}) {
  const t0 = todayUTC(today);
  const out = [];
  for (const [kind, mmdd] of [['noel', '12-25'], ['anniversaire', p.birthday]]) {
    if (!mmdd) continue;
    const next = t0 + daysUntil(mmdd, today) * 86_400_000;
    const at = [next];
    const [m, d] = mmdd.split('-').map(Number);
    if (past) at.push(Date.UTC(new Date(next).getUTCFullYear() - 1, m - 1, d));
    for (const t of at) {
      const left = Math.round((t - t0) / 86_400_000);
      if (left >= -GRACE) out.push({ event: `${kind}:${isoDay(t)}`, kind, on: isoDay(t), in: left });
    }
  }
  return out.sort((a, b) => a.in - b.in);
}

function formatPublicPerson(p, t, preloaded = null) {
  const likes = [...t.values()].filter((x) => x.level > 0);
  const out = {
    id: p.uuid,
    name: p.name,
    palette: p.palette,
    birthday: p.birthday,
    birthdayIn: p.birthday ? daysUntil(p.birthday) : null,
    as: p.as,
    motifs: motifs(t),
    likes: likes.length,
    top: likes.sort((a, b) => b.level * (b.weight ?? 1) - a.level * (a.weight ?? 1) || b.depth - a.depth).slice(0, 5).map((x) => x.label),
    specs: p.as === 'self' ? (p.specs_self || '') : (p.specs_others || ''),
  };
  if (p.as === 'self') {
    out.birthYear = p.birth_year || null;
  }
  if (p.as === 'giver') {
    const { adultOk, ...age } = ageOf(p, t, preloaded?.relations ?? null);
    const n = preloaded?.statusCounts || Object.fromEntries(q.all(`SELECT CASE WHEN wished IS NOT NULL AND status = 'kept' THEN 'wish' ELSE status END AS s, COUNT(*) AS n FROM ideas i WHERE person_id = ? AND NOT (withdrawn = 1 AND status = 'kept') AND ${ideaSeen()} GROUP BY s`, p.id, p.viewer).map((r) => [r.s, r.n]));
    Object.assign(out, {
      relation: p.relation,
      relationLabel: RELATIONS[p.relation] || '',
      role: p.role,
      pinned: !!p.pinned,
      claimed: !!p.self_user_id,
      birthYear: p.birth_year || null,
      specsSelf: p.specs_self || '',
      ageShift: p.age_shift,
      age,
      wishes: n.wish || 0,
      kept: n.kept || 0,
      reserved: n.reserved || 0,
    });
    // gifts : cadeaux prévus ou déjà offerts pour cette fête précise.
    const ready = preloaded?.readyCounts || Object.fromEntries(q.all(`SELECT event, COUNT(*) AS n FROM ideas i WHERE person_id = ? AND event IS NOT NULL AND status IN ('reserved', 'given') AND ${ideaSeen()} GROUP BY event`, p.id, p.viewer).map((r) => [r.event, r.n]));
    // recent : fêtes du mois écoulé, pour un cadeau offert en retard.
    out.recent = eventsOf(p, { past: true }).filter((e) => e.in < 0);
    out.events = eventsOf(p).map((e) => ({ ...e, gifts: ready[e.event] || 0 }));
  }
  return out;
}

/** Ce que l'interface affiche d'une personne. */
export function publicPerson(p, t = tastes(p)) {
  return formatPublicPerson(p, t);
}

function groupByPerson(rows, keyFn, valFn) {
  const map = new Map();
  for (const r of rows) {
    let list = map.get(r.person_id);
    if (!list) {
      list = [];
      map.set(r.person_id, list);
    }
    if (keyFn) list.push([keyFn(r), valFn(r)]);
    else list.push(valFn ? valFn(r) : r);
  }
  return map;
}

/** Version groupée de publicPerson pour l'accueil : 5 requêtes par lot de 200 profils au lieu de 5 par proche. */
function publicPeopleBatch(rows, viewerId, nowMs) {
  const ids = rows.map((p) => p.id);
  const ph = ids.map(() => '?').join(',');
  const customsByPerson = groupByPerson(q.all(`SELECT * FROM custom_topics WHERE person_id IN (${ph})`, ...ids));
  const interestsByPerson = groupByPerson(
    q.all(
      `SELECT i.person_id, i.topic, i.source, i.level, i.updated_at, m.relation
       FROM interests i
       LEFT JOIN members m ON m.person_id = i.person_id AND m.user_id = i.author_id
       WHERE i.person_id IN (${ph})
       ORDER BY i.source = 'self'`,
      ...ids
    )
  );
  const needRelIds = rows.filter((p) => !p.birth_year).map((p) => p.id);
  const relationsByPerson = needRelIds.length
    ? groupByPerson(
        q.all(`SELECT person_id, relation FROM members WHERE person_id IN (${needRelIds.map(() => '?').join(',')})`, ...needRelIds),
        null,
        (r) => r.relation
      )
    : new Map();
  const statusByPerson = groupByPerson(
    q.all(
      `SELECT i.person_id, CASE WHEN wished IS NOT NULL AND status = 'kept' THEN 'wish' ELSE status END AS s, COUNT(*) AS n
       FROM ideas i
       WHERE i.person_id IN (${ph}) AND NOT (withdrawn = 1 AND status = 'kept') AND ${ideaSeen()}
       GROUP BY i.person_id, s`,
      ...ids,
      viewerId
    ),
    (r) => r.s,
    (r) => r.n
  );
  const readyByPerson = groupByPerson(
    q.all(
      `SELECT i.person_id, i.event, COUNT(*) AS n
       FROM ideas i
       WHERE i.person_id IN (${ph}) AND i.event IS NOT NULL AND status IN ('reserved', 'given') AND ${ideaSeen()}
       GROUP BY i.person_id, i.event`,
      ...ids,
      viewerId
    ),
    (r) => r.event,
    (r) => r.n
  );
  return rows.map((row) => {
    const p = { ...row, as: 'giver', source: 'others', viewer: viewerId };
    const t = buildTastes(customsByPerson.get(p.id) || [], interestsByPerson.get(p.id) || [], nowMs);
    return formatPublicPerson(p, t, {
      relations: relationsByPerson.get(p.id) || [],
      statusCounts: Object.fromEntries(statusByPerson.get(p.id) || []),
      readyCounts: Object.fromEntries(readyByPerson.get(p.id) || []),
    });
  });
}

export function publicPeople(rows, viewerId) {
  if (!rows.length) return [];
  const nowMs = Date.now();
  const out = [];
  for (let i = 0; i < rows.length; i += 200) {
    out.push(...publicPeopleBatch(rows.slice(i, i + 200), viewerId, nowMs));
  }
  return out;
}
