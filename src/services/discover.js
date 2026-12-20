// Les cartes de « Découvrir » : du plus large au plus fin, avec une part de hasard.
import { q } from '../db/index.js';
import { TOPICS, pathOf, isAdultTopic } from '../data/taxonomy.js';
import { CATALOGUE } from '../data/catalogue.js';
import { tastes, ageOf, STALE_DAYS } from './people.js';
import { sameThing } from './match.js';

export function nextCards(p, { count = 8, exclude = [] } = {}) {
  const t = tastes(p);
  const age = ageOf(p, t);
  const self = p.as === 'self';
  const out = new Set(exclude);
  // « Bof » et « Je ne sais pas » écartent une carte deux mois, et seulement pour qui l'a dit ; les autres réponses, pour de bon.
  const mixed = new Set(); // branches où « ça dépend »
  for (const a of q.all("SELECT key, value, nuance, source, updated_at > datetime('now', '-60 days') AS recent FROM answers WHERE person_id = ?", p.id)) {
    if (a.nuance === 'depends' && a.key.startsWith('t:') && (!self || a.source === 'self')) mixed.add(a.key.slice(2));
    if (a.value === 'skip' ? a.source === p.source && a.recent : !self || a.source === 'self') out.add(a.key);
  }
  const level = (id) => t.get(id)?.level ?? 0;
  // Aimer un goût précis vaut aussi pour les branches au-dessus ; en écarter une écarte ce qu'elle contient.
  const warm = new Set();
  for (const x of t.values()) if (x.level > 0) for (let n = TOPICS.get(x.parent); n; n = TOPICS.get(n.parent)) warm.add(n.id);
  const rejected = (n) => {
    for (let k = n; k; k = TOPICS.get(k.parent)) if (level(k.id) < 0) return true;
    return false;
  };
  const suits = (lo, hi) => !age.known || (hi >= age.from && lo <= age.to);
  const likes = [...t.values()].filter((x) => x.level > 0).length;
  const pool = [];
  const add = (card, weight, first = false) => !out.has(card.key) && pool.push({ card, weight, first });

  for (const n of TOPICS.values()) {
    if (n.id === 'other' || t.has(n.id) || warm.has(n.id) || rejected(n) || (isAdultTopic(n) && !age.adultOk)) continue;
    if (n.age && !suits(...n.age)) continue;
    const up = level(n.parent);
    const upW = up * (t.get(n.parent)?.weight ?? 1);
    const weight = n.depth === 0 ? (likes < 6 ? 14 : 5) : mixed.has(n.parent) ? 14 : up > 0 ? 6 + upW * 2 + n.depth : warm.has(n.parent) ? 3 : n.depth === 1 ? 0.12 : 0;
    if (!weight) continue;
    add({ key: `t:${n.id}`, type: 'topic', label: n.label, path: pathOf(n.id).slice(0, -1), root: n.root, examples: n.children.slice(0, 4).map((c) => c.label) }, weight, mixed.has(n.parent));
  }
  // Centres d'intérêt déjà ajoutés mais anciens : on repose la question pour les revalider ou les écarter.
  for (const x of t.values()) {
    if (!x.stale || x.level <= 0 || x.source !== p.source) continue;
    const node = x.custom ? null : TOPICS.get(x.id);
    if (node && isAdultTopic(node) && !age.adultOk) continue;
    const examples = node ? node.children.slice(0, 4).map((c) => c.label) : [];
    const weight = 24 + Math.min(16, Math.floor((x.ageDays - STALE_DAYS) / 30));
    add(
      {
        key: `t:${x.id}`,
        type: 'topic',
        label: x.label,
        path: x.path.slice(0, -1),
        root: x.root,
        examples,
        revalidate: true,
        ageDays: x.ageDays,
        previousLevel: x.level,
      },
      weight
    );
  }
  if (likes >= 3) {
    const owned = q.all('SELECT label, source FROM belongings WHERE person_id = ?', p.id).filter((b) => !self || b.source === 'self');
    for (const i of CATALOGUE) {
      if ((i.adult && !age.adultOk) || !suits(i.minAge, i.maxAge) || i.topics.some((id) => level(id) < 0)) continue;
      const hit = i.topics.find((id) => level(id) > 0);
      if (!hit || owned.some((o) => sameThing(o.label, i.title))) continue;
      add({ key: `i:${i.id}`, type: 'item', label: i.title, path: [TOPICS.get(hit).label], root: TOPICS.get(hit).root, kind: i.kind, examples: [] }, 3 + level(hit) * (t.get(hit)?.weight ?? 1));
    }
  }
  // Les précisions d'une branche « ça dépend » passent toujours devant ; le reste est un tirage pondéré sans remise :
  // plus le poids est grand, plus la carte a de chances de sortir tôt.
  return pool
    .map((x) => ({ card: x.card, first: x.first, k: Math.random() ** (1 / x.weight) }))
    .sort((a, b) => b.first - a.first || b.k - a.k)
    .slice(0, count)
    .map((x) => x.card);
}
