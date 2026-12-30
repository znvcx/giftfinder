// Du choix au déballage : pour quelle fête, où on en est, combien, à plusieurs, et l'accueil reçu.
// Rien de tout cela n'est jamais montré à la personne concernée.
import { q, tx } from '../db/index.js';
import { HttpError, cleanText, criteriaLines, jsonParse } from '../lib/util.js';
import { CATALOGUE } from '../data/catalogue.js';
import { addBelonging, setTaste, spotTopics } from './learn.js';
import { inferTopics } from './clues.js';
import { parsePrice } from './links.js';
import { GRACE, RELATIONS, daysTo, eventsOf, ideaSeen } from './people.js';
import { listCustomEvents } from './events.js';
import { uuid } from '../db/index.js';

const STATUSES = ['new', 'kept', 'reserved', 'given', 'dismissed', 'owned'];
const PROGRESS = ['chosen', 'bought', 'wrapped'];
export const REASONS = { price: 'trop cher', style: 'pas son style', plain: 'trop banal', seen: 'déjà vu' };
export const REASONS_LABELS = { price: 'Trop cher', style: 'Pas son style', plain: 'Trop banal', seen: 'Déjà vu' };
export const FEEDBACK = { love: 'coup de cœur', good: 'bien accueilli', meh: 'accueil tiède', swapped: 'échangé', unknown: 'accueil inconnu' };
export const FEEDBACK_LABELS = { love: 'Coup de cœur', good: 'Bien', meh: 'Bof', swapped: 'Échangé' };
export const STAGES_LABELS = { chosen: 'Choisi', bought: 'Acheté', wrapped: 'Emballé' };
const oneOf = (list, v, what) => {
  if (!list.includes(v)) throw new HttpError(400, `${what} invalide.`);
  return v;
};
/** Montant facultatif : null si vide, erreur si illisible. */
function amountOf(v, message) {
  const n = parsePrice(v ?? '');
  if (n === null && String(v ?? '').trim()) throw new HttpError(400, message);
  return n;
}

export const ideaSql = 'SELECT i.*, u.name AS holder_name, w.version AS image FROM ideas i LEFT JOIN users u ON u.id = i.holder_id LEFT JOIN wish_images w ON w.idea = i.uuid WHERE i.person_id = ?';

export function findIdea(p, id) {
  const i = q.one(`${ideaSql} AND i.uuid = ? AND ${ideaSeen()}`, p.id, String(id), p.viewer);
  if (!i) throw new HttpError(404, 'Idée introuvable.');
  return i;
}

/** Fête d'un cadeau qu'on réserve : celle pour laquelle l'idée a été cherchée, sinon la prochaine. */
export function defaultEvent(p, occasion = '') {
  const events = eventsOf(p);
  const said = occasion.trim();
  const kind = /^no[eë]l/i.test(said) ? 'noel' : /^anniv/i.test(said) ? 'anniversaire' : null;
  if (said && !kind) return 'autre';
  return (events.find((e) => e.kind === kind) || events[0]).event;
}

const noted = (p, topic) => q.one("SELECT level FROM interests WHERE person_id = ? AND topic = ? AND source = 'others'", p.id, topic)?.level ?? null;

/** Oublie ce que l'accueil d'un cadeau avait appris, sauf les goûts changés depuis. */
function forgetFeedback(p, user, i) {
  for (const { id, level, was } of jsonParse(i.feedback_learned, [])) {
    if (noted(p, id) !== level) continue;
    if (was == null) q.run("DELETE FROM interests WHERE person_id = ? AND topic = ? AND source = 'others'", p.id, id);
    else setTaste(p, user.id, id, was);
  }
  q.run("UPDATE ideas SET feedback = NULL, feedback_learned = '[]' WHERE uuid = ?", i.uuid);
}

/** Un cadeau qui a plu confirme les goûts qu'il touche. Un accueil tiède ne prouve pas un « non » : les idées suivantes en tiennent compte, sans plus. */
function setFeedback(p, user, i, feedback) {
  if (i.status !== 'given') throw new HttpError(400, 'Ce cadeau n’est pas encore offert.');
  forgetFeedback(p, user, i);
  const learned = [];
  if (feedback === 'love' || feedback === 'good') {
    const level = feedback === 'love' ? 2 : 1;
    for (const id of CATALOGUE.find((c) => c.title === i.title)?.topics || spotTopics(i.title)) {
      const was = noted(p, id);
      if (inferTopics(p, user.id, [id], level).length) learned.push({ id, level, was });
    }
  }
  // Échangé : la personne ne l'a plus.
  if (feedback === 'swapped') q.run('DELETE FROM belongings WHERE person_id = ? AND origin = ?', p.id, `idea:${i.uuid}`);
  else addBelonging(p, user.id, i.title, `idea:${i.uuid}`, { read: true });
  q.run('UPDATE ideas SET feedback = ?, feedback_learned = ? WHERE uuid = ?', feedback, JSON.stringify(learned), i.uuid);
}

/** Change un cadeau : statut, fête, avancement, prix payé, cadeau commun, mot, accueil. */
export function updateGift(p, user, id, b) {
  tx(() => {
    let i = findIdea(p, id);
    if (i.holder_id && i.holder_id !== user.id) throw new HttpError(409, `${i.holder_name} s’occupe déjà de ce cadeau.`);
    const status = b.status === undefined ? i.status : oneOf(STATUSES, String(b.status), 'Statut');
    if (b.status !== undefined && i.wished === 'self' && ['new', 'dismissed'].includes(status)) throw new HttpError(400, `Cette demande vient de ${p.name} : elle ne peut pas être écartée.`);
    const holds = status === 'reserved' || status === 'given';
    if (b.status !== undefined) {
      if (i.status === 'given' && status !== 'given') forgetFeedback(p, user, i);
      const reason = status === 'dismissed' && Object.hasOwn(REASONS, b.reason ?? '') ? b.reason : null;
      q.run('UPDATE ideas SET status = ?, holder_id = ?, reason = ? WHERE uuid = ?', status, holds ? user.id : null, reason, i.uuid);
      if (status !== i.status) q.run("UPDATE ideas SET updated_at = datetime('now') WHERE uuid = ?", i.uuid);
      if (holds) q.run('UPDATE ideas SET event = COALESCE(event, ?) WHERE uuid = ?', defaultEvent(p, i.occasion), i.uuid);
      else {
        q.run("UPDATE ideas SET event = NULL, progress = 'chosen', paid = NULL, shared = 0, card = NULL WHERE uuid = ?", i.uuid);
        q.run('DELETE FROM gift_shares WHERE idea = ?', i.uuid);
      }
      // Offert ou déjà possédé : l'objet rejoint ce que la personne a, pour ne plus être proposé.
      const origin = `idea:${i.uuid}`;
      // Un objet qu'elle avait déjà en dit long sur ses goûts ; un cadeau choisi par un proche, seulement s'il a plu.
      if (status === 'owned' || (status === 'given' && i.status !== 'given')) addBelonging(p, user.id, i.title, origin, { read: status === 'given' });
      else if (status !== 'given') q.run('DELETE FROM belongings WHERE person_id = ? AND origin = ?', p.id, origin);
      if (status === 'given') q.run('DELETE FROM public_wish_claims WHERE idea = ?', i.uuid);
      i = findIdea(p, id);
    }
    if (!holds && ['event', 'progress', 'paid', 'shared', 'card'].some((k) => b[k] !== undefined)) throw new HttpError(400, 'Dis d’abord que tu t’occupes de ce cadeau.');
    const set = (column, value) => q.run(`UPDATE ideas SET ${column} = ? WHERE uuid = ?`, value, i.uuid);
    if (b.event !== undefined) {
      const validCustom = listCustomEvents(user).map((e) => e.key);
      set('event', oneOf(['autre', i.event, ...eventsOf(p, { past: true }).map((e) => e.event), ...validCustom], String(b.event), 'Fête'));
    }
    if (b.progress !== undefined) set('progress', oneOf(PROGRESS, String(b.progress), 'Étape'));
    if (b.paid !== undefined) set('paid', amountOf(b.paid, 'Écris le prix en chiffres, par exemple 24,90.'));
    if (b.card !== undefined) set('card', cleanText(b.card, 2000) || null);
    if (b.shared !== undefined) {
      set('shared', b.shared === true);
      if (b.shared !== true) q.run('DELETE FROM gift_shares WHERE idea = ?', i.uuid);
    }
    if (b.feedback === null) forgetFeedback(p, user, i);
    else if (b.feedback !== undefined) setFeedback(p, user, i, oneOf(Object.keys(FEEDBACK), String(b.feedback), 'Réponse'));
  });
}

/** Sa part dans un cadeau commun. Vide ou zéro : ne participe plus. */
export function setShare(p, user, id, value, paid) {
  const i = findIdea(p, id);
  if (!i.shared || i.status !== 'reserved') throw new HttpError(409, 'Ce cadeau n’est pas, ou plus, un cadeau commun.');
  const amount = amountOf(value, 'Écris ta part en chiffres, par exemple 20.');
  if (amount) {
    q.run(
      'INSERT INTO gift_shares (idea, user_id, amount, paid) VALUES (?, ?, ?, ?) ON CONFLICT (idea, user_id) DO UPDATE SET amount = excluded.amount' + (paid !== undefined ? ', paid = excluded.paid' : ''),
      i.uuid, user.id, amount, paid ? 1 : 0
    );
  } else {
    q.run('DELETE FROM gift_shares WHERE idea = ? AND user_id = ?', i.uuid, user.id);
  }
}

/** Marque la part d'un proche comme remboursée (accessible au porteur ou au proche concerné). */
export function setSharePaid(p, user, id, memberUuid, paid) {
  const i = findIdea(p, id);
  if (!i.shared || i.status !== 'reserved') throw new HttpError(409, 'Ce cadeau n’est pas un cadeau commun.');
  const target = q.one('SELECT id FROM users WHERE uuid = ?', String(memberUuid));
  if (!target) throw new HttpError(404, 'Participant introuvable.');
  if (i.holder_id !== user.id && target.id !== user.id) throw new HttpError(403, 'Seule la personne qui avance ou le participant peut modifier ce statut.');
  const r = q.run('UPDATE gift_shares SET paid = ? WHERE idea = ? AND user_id = ?', paid ? 1 : 0, i.uuid, target.id);
  if (!r.changes) throw new HttpError(404, 'Part introuvable.');
}

export const sharesOf = (idea, userId) =>
  q
    .all('SELECT s.amount, s.paid, s.user_id, u.uuid, u.name FROM gift_shares s JOIN users u ON u.id = s.user_id WHERE s.idea = ? ORDER BY s.rowid', idea)
    .map((s) => ({ userId: s.uuid, name: s.name, amount: s.amount, paid: !!s.paid, me: s.user_id === userId }));

// ---------------------------------------------------------------- idées secrètes

/** viewers : null pour tous les proches, sinon les identifiants de ceux à qui l'idée est confiée ([] : personne d'autre). */
export function setViewers(p, user, id, viewers) {
  tx(() => {
    const i = findIdea(p, id);
    if (i.author_id !== user.id) throw new HttpError(403, 'Seule la personne qui a ajouté cette idée choisit qui la voit.');
    if (i.wished) throw new HttpError(400, 'Un cadeau demandé reste visible de tous les proches.');
    if (viewers !== null && !Array.isArray(viewers)) throw new HttpError(400, 'Liste de proches invalide.');
    const circle = new Map(q.all('SELECT u.uuid, u.id FROM members m JOIN users u ON u.id = m.user_id WHERE m.person_id = ? AND u.id <> ?', p.id, user.id).map((r) => [r.uuid, r.id]));
    const chosen = [...new Set((viewers || []).map(String))].map((v) => {
      if (!circle.has(v)) throw new HttpError(400, 'L’un de ces proches ne complète pas ce profil.');
      return circle.get(v);
    });
    q.run('UPDATE ideas SET restricted = ? WHERE uuid = ?', viewers !== null, i.uuid);
    q.run('DELETE FROM idea_viewers WHERE idea = ?', i.uuid);
    for (const u of chosen) q.run('INSERT INTO idea_viewers (idea, user_id) VALUES (?, ?)', i.uuid, u);
  });
}

/** Qui partage le secret d'une idée : ses autres confidents, et pour son auteur la liste cochée. */
export function secretOf(row, userId) {
  const names = q
    .all(
      `SELECT name FROM users WHERE id <> ? AND id IN (SELECT author_id FROM ideas WHERE uuid = ? UNION SELECT holder_id FROM ideas WHERE uuid = ?
         UNION SELECT user_id FROM idea_viewers WHERE idea = ? UNION SELECT user_id FROM gift_shares WHERE idea = ?) ORDER BY name COLLATE NOCASE`,
      userId, row.uuid, row.uuid, row.uuid, row.uuid
    )
    .map((u) => u.name);
  const listed = row.author_id === userId ? q.all('SELECT u.uuid FROM idea_viewers v JOIN users u ON u.id = v.user_id WHERE v.idea = ?', row.uuid).map((u) => u.uuid) : undefined;
  return { names, viewers: listed };
}

// ---------------------------------------------------------------- commentaires entre proches

export const commentsOf = (ideaUuid, userId) =>
  q
    .all('SELECT c.uuid, c.text, c.created_at, c.author_id, u.name FROM idea_comments c JOIN users u ON u.id = c.author_id WHERE c.idea = ? ORDER BY c.created_at, c.rowid', ideaUuid)
    .map((c) => ({ id: c.uuid, text: c.text, author: c.name, mine: c.author_id === userId, date: c.created_at }));

export function addComment(p, user, ideaUuid, text) {
  const i = findIdea(p, ideaUuid);
  const body = cleanText(text, 800);
  if (!body) throw new HttpError(400, 'Écris un message.');
  const id = uuid();
  q.run('INSERT INTO idea_comments (uuid, idea, person_id, author_id, text) VALUES (?, ?, ?, ?, ?)', id, i.uuid, p.id, user.id, body);
  return commentsOf(i.uuid, user.id);
}

export function deleteComment(p, user, ideaUuid, commentUuid) {
  const i = findIdea(p, ideaUuid);
  const r = q.run('DELETE FROM idea_comments WHERE uuid = ? AND idea = ? AND author_id = ?', String(commentUuid), i.uuid, user.id);
  if (!r.changes) throw new HttpError(404, 'Commentaire introuvable.');
  return commentsOf(i.uuid, user.id);
}

/** La date de l'anniversaire change : les cadeaux prévus pour le prochain suivent. */
export function moveBirthday(p, birthday) {
  const next = (x) => eventsOf(x).find((e) => e.kind === 'anniversaire')?.event;
  const before = next(p);
  if (before) q.run("UPDATE ideas SET event = ? WHERE person_id = ? AND event = ? AND status = 'reserved'", next({ ...p, birthday }) || 'autre', p.id, before);
}

// ---------------------------------------------------------------- le tableau des fêtes

/** Ce qu'un cadeau coûte à ce compte, dans sa devise. foreign : prix connu dans une autre devise, donc pas compté. */
function costOf(i, user, myShareMap = null) {
  if (i.shared) {
    const mine = myShareMap ? (myShareMap.get(i.uuid) || 0) : (sharesOf(i.uuid, user.id).find((s) => s.me)?.amount || 0);
    if (!mine) return {};
    if (i.currency !== user.currency) return { foreign: true };
    return i.progress === 'chosen' && i.status === 'reserved' ? { planned: mine } : { spent: mine };
  }
  if (i.holder_id !== user.id) return {};
  if (i.paid != null) return { spent: i.paid };
  if (i.price_max == null) return {};
  return i.currency === user.currency ? { planned: i.price_max } : { foreign: true };
}

/** Parts du compte courant sur les cadeaux communs (1 requête au lieu de N). */
const mySharesMap = (userId) =>
  new Map(q.all('SELECT idea, amount FROM gift_shares WHERE user_id = ?', userId).map((s) => [s.idea, s.amount]));

/** Chaque fête, et pour chacun : ce qui est prévu, où ça en est, ce que ça coûte. */
export function board(user) {
  const people = q.all('SELECT p.* FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? ORDER BY p.name COLLATE NOCASE', user.id);
  const budgets = new Map(q.all('SELECT event, amount FROM event_budgets WHERE user_id = ?', user.id).map((r) => [r.event, r.amount]));
  const myShares = mySharesMap(user.id);
  const customEvents = listCustomEvents(user);
  const held = new Map();
  for (const i of q.all(
    `SELECT i.*, u.name AS holder_name FROM ideas i JOIN members m ON m.person_id = i.person_id AND m.user_id = ? LEFT JOIN users u ON u.id = i.holder_id
     WHERE i.status IN ('reserved', 'given') AND i.event IS NOT NULL AND ${ideaSeen()} ORDER BY i.created_at, i.rowid`,
    user.id, user.id
  )) {
    const key = `${i.person_id} ${i.event}`;
    held.set(key, [...(held.get(key) || []), i]);
  }
  const waiting = new Map(q.all(`SELECT i.person_id AS id, COUNT(*) AS n FROM ideas i JOIN members m ON m.person_id = i.person_id AND m.user_id = ? WHERE i.status = 'kept' AND i.withdrawn = 0 AND ${ideaSeen()} GROUP BY i.person_id`, user.id, user.id).map((r) => [r.id, r.n]));
  const row = (p, e) => ({
    person: { id: p.uuid, name: p.name },
    on: e.on || null,
    in: e.in ?? null,
    kept: waiting.get(p.id) || 0,
    gifts: (held.get(`${p.id} ${e.event}`) || []).map((i) => ({
      id: i.uuid,
      title: i.title,
      kind: i.kind,
      event: i.event,
      status: i.status,
      progress: i.progress,
      mine: i.holder_id === user.id,
      holder: i.holder_name || null,
      shared: !!i.shared,
      feedback: i.feedback,
      paid: i.holder_id === user.id ? i.paid : null,
      ...costOf(i, user, myShares),
    })),
  });
  const section = (key, kind, rows, extra = {}) => {
    const gifts = rows.flatMap((r) => r.gifts);
    const sum = (k) => Math.round(gifts.reduce((n, g) => n + (g[k] || 0), 0) * 100) / 100;
    return { key, kind, ...extra, rows, spent: sum('spent'), planned: sum('planned'), foreign: gifts.filter((g) => g.foreign).length };
  };
  const noels = eventsOf({ birthday: null }, { past: true }).map((e) => {
    const rows = people.map((p) => row(p, e));
    const budget = budgets.get(e.event) ?? null;
    // Un Noël passé ne garde que les cadeaux faits : plus rien n'y est « à trouver ».
    return section(e.event, 'noel', e.in < 0 ? rows.filter((r) => r.gifts.length) : rows, { on: e.on, in: e.in, budget });
  });
  const birthdays = people
    .flatMap((p) =>
      eventsOf(p, { past: true })
        .filter((e) => e.kind === 'anniversaire')
        .map((e) => {
          const budgetKey = `${e.event}:${p.uuid}`;
          return { ...row(p, e), event: e.event, budgetKey, budget: budgets.get(budgetKey) ?? null };
        })
    )
    .filter((r) => r.in >= 0 || r.gifts.length)
    .sort((a, b) => a.in - b.in);
  const customSections = customEvents.map((e) => {
    const targetPeople = e.person ? people.filter((p) => p.uuid === e.person.id) : people;
    const rows = targetPeople.map((p) => row(p, { event: e.key, on: e.on, in: e.in })).filter((r) => e.person || r.gifts.length);
    const budget = budgets.get(e.key) ?? null;
    return section(e.key, 'custom', rows, { title: e.title, date: e.date, recurring: e.recurring, on: e.on, in: e.in, budget, person: e.person });
  });
  const others = people
    .map((p) => row(p, { event: 'autre' }))
    .map((r) => ({ ...r, gifts: r.gifts.filter((g) => g.status === 'reserved') }))
    .filter((r) => r.gifts.length);
  return {
    currency: user.currency,
    customEvents,
    sections: [
      ...noels,
      ...customSections,
      section('anniversaires', 'anniversaire', birthdays),
      section('autres', 'autre', others),
    ].filter((s) => s.rows.length || s.kind === 'custom'),
  };
}

export function setBudget(user, event, value) {
  const isNoel = eventsOf({ birthday: null }, { past: true }).some((e) => e.event === event);
  const bdayMatch = /^anniversaire:\d{4}-\d{2}-\d{2}:([^:]+)$/.exec(event);
  const isBday = !!bdayMatch && !!q.one('SELECT 1 FROM people p JOIN members m ON m.person_id = p.id WHERE p.uuid = ? AND m.user_id = ?', bdayMatch[1], user.id);
  const customMatch = /^custom:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(event);
  const isCustom = !!customMatch && !!q.one('SELECT 1 FROM custom_events WHERE uuid = ? AND user_id = ?', customMatch[1], user.id);
  if (!isNoel && !isBday && !isCustom) throw new HttpError(400, 'Fête invalide.');
  const amount = amountOf(value, 'Écris le budget en chiffres, par exemple 300.');
  if (amount) q.run('INSERT INTO event_budgets (user_id, event, amount) VALUES (?, ?, ?) ON CONFLICT (user_id, event) DO UPDATE SET amount = excluded.amount', user.id, event, amount);
  else q.run('DELETE FROM event_budgets WHERE user_id = ? AND event = ?', user.id, event);
}

/** Liste de courses : tous les cadeaux réservés par ce compte (à acheter / emballer). */
export function shoppingList(user) {
  return q.all(
    `SELECT i.uuid, i.title, i.event, i.progress, i.url, i.site, i.price_max, i.currency, i.paid, i.criteria_self, i.criteria_others, i.details,
            p.uuid AS person_id, p.name AS person_name
     FROM ideas i
     JOIN people p ON p.id = i.person_id
     WHERE i.holder_id = ? AND i.status = 'reserved'
     ORDER BY i.progress = 'chosen' DESC, p.name COLLATE NOCASE, i.title`,
    user.id
  ).map((i) => ({
    id: i.uuid,
    person: { id: i.person_id, name: i.person_name },
    title: i.title,
    event: i.event,
    progress: i.progress,
    url: i.url,
    site: i.site,
    priceMax: i.price_max,
    currency: i.currency,
    paid: i.paid,
    details: i.details,
    criteria: criteriaLines(`${i.criteria_self || ''}\n${i.criteria_others || ''}`),
  }));
}

// ---------------------------------------------------------------- relances de l'accueil

/**
 * Date de la fête d'un cadeau, ou null (« autre », fête supprimée). Une fête personnalisée ne porte pas sa date
 * dans sa clé : si elle revient chaque année, c'est sa dernière date depuis `since`, sinon la prochaine.
 */
function eventDay(event, since, customByKey) {
  if (!event?.includes(':')) return null;
  if (!event.startsWith('custom:')) return event.split(':')[1];
  const parts = event.split(':');
  if (parts.length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(parts[2])) return parts[2];
  const e = customByKey.get(event);
  if (!e) return null;
  if (!e.recurring) return e.date;
  const [, m, d] = e.date.split('-').map(Number);
  const last = new Date(Date.UTC(Number(e.on.slice(0, 4)) - 1, m - 1, d)).toISOString().slice(0, 10);
  return last >= since && last >= e.date ? last : e.on;
}

/** Ce qu'il reste à dire des cadeaux dont ce compte s'est occupé : « offert ? », puis « ça lui a plu ? ». */
export function followUps(user) {
  const out = [];
  const customByKey = new Map(listCustomEvents(user).map((e) => [e.key, e]));
  for (const i of q.all(
    `SELECT i.uuid, i.title, i.status, i.event, date(i.updated_at) AS since, p.uuid AS person, p.name FROM ideas i JOIN people p ON p.id = i.person_id
     JOIN members m ON m.person_id = p.id AND m.user_id = i.holder_id
     WHERE i.holder_id = ? AND (i.status = 'reserved' OR (i.status = 'given' AND i.feedback IS NULL)) ORDER BY i.updated_at DESC`,
    user.id
  )) {
    const on = eventDay(i.event, i.since, customByKey);
    const past = on !== null && daysTo(on) < 0;
    const ago = -daysTo(past ? on : i.since);
    let ask = null;
    if (ago <= 3 * GRACE) {
      if (i.status === 'reserved') ask = past ? 'given' : null;
      else if (ago >= 2) ask = 'feedback';
    }
    if (ask) out.push({ ask, id: i.uuid, title: i.title, person: { id: i.person, name: i.name } });
  }
  return out.slice(0, 3);
}

/** Semaine ISO, « 2026-W51 ». */
export function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const week = Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** La question de la semaine porte sur la personne dont on n'a rien noté depuis le plus longtemps. */
export function weeklyQuestion(user) {
  const week = isoWeek();
  if (user.asked_week === week) return null;
  const p = q.one(
    `SELECT * FROM (SELECT p.id, p.uuid, p.name, (SELECT MAX(n.created_at) FROM notes n WHERE n.person_id = p.id AND n.source = 'others') AS last
     FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? AND p.created_at <= datetime('now', '-3 days'))
     WHERE last IS NULL OR last <= datetime('now', '-7 days') ORDER BY last IS NOT NULL, last, id LIMIT 1`,
    user.id
  );
  return p ? { person: { id: p.uuid, name: p.name }, n: Number(week.slice(-2)) } : null;
}
export const closeQuestion = (user) => q.run('UPDATE users SET asked_week = ? WHERE id = ?', isoWeek(), user.id);

// ---------------------------------------------------------------- vue d'ensemble (résumé global)

const round2 = (n) => Math.round(n * 100) / 100;

function eventTitleOf(event, customByKey) {
  if (!event || event === 'autre') return 'Autre occasion';
  if (customByKey.has(event)) return customByKey.get(event).title;
  const cm = /^custom:([^:]+):(\d{4})-\d{2}-\d{2}$/.exec(event);
  if (cm) {
    const found = [...customByKey.values()].find((e) => e.id === cm[1]);
    if (found) return `${found.title} ${cm[2]}`;
  }
  const m = /^(noel|anniversaire):(\d{4})/.exec(event);
  return m ? `${m[1] === 'noel' ? 'Noël' : 'Anniversaire'} ${m[2]}` : 'Autre occasion';
}

/** Résumé complet : totaux globaux, budgets par fête et par proche/enfant, cadeaux prévus. */
export function overview(user) {
  const b = board(user);
  const customByKey = new Map(b.customEvents.map((e) => [e.key, e]));
  const events = b.sections.map((s) => {
    const budget =
      s.kind === 'anniversaire'
        ? s.rows.some((r) => r.budget != null)
          ? round2(s.rows.reduce((n, r) => n + (r.budget || 0), 0))
          : null
        : (s.budget ?? null);
    const total = round2(s.spent + s.planned);
    const giftsCount = s.rows.reduce((n, r) => n + r.gifts.length, 0);
    const donePeople = s.rows.filter((r) => r.gifts.length > 0).length;
    const title =
      s.kind === 'noel'
        ? eventTitleOf(s.key, customByKey)
        : s.kind === 'custom'
          ? s.title
          : s.kind === 'anniversaire'
            ? 'Anniversaires'
            : 'Autres occasions';
    return {
      key: s.key,
      kind: s.kind,
      title,
      on: s.on ?? null,
      in: s.in ?? null,
      spent: s.spent,
      planned: s.planned,
      total,
      budget,
      left: budget != null ? round2(budget - total) : null,
      foreign: s.foreign,
      giftsCount,
      donePeople,
      totalPeople: s.rows.length,
      rows: s.rows,
    };
  });

  const members = q.all(
    `SELECT p.*, m.relation, pb.amount AS person_budget
     FROM members m
     JOIN people p ON p.id = m.person_id
     LEFT JOIN person_budgets pb ON pb.person_id = p.id AND pb.user_id = m.user_id
     WHERE m.user_id = ?
     ORDER BY (m.relation = 'enfant') DESC, p.name COLLATE NOCASE`,
    user.id
  );
  const keptMap = new Map(
    q.all(`SELECT i.person_id AS id, COUNT(*) AS n FROM ideas i JOIN members m ON m.person_id = i.person_id AND m.user_id = ? WHERE i.status = 'kept' AND i.withdrawn = 0 AND ${ideaSeen()} GROUP BY i.person_id`, user.id, user.id).map((r) => [r.id, r.n])
  );
  const wishMap = new Map(
    q.all("SELECT i.person_id AS id, COUNT(*) AS n FROM ideas i JOIN members m ON m.person_id = i.person_id AND m.user_id = ? WHERE i.wished IS NOT NULL AND i.withdrawn = 0 AND i.status IN ('new', 'kept') GROUP BY i.person_id", user.id).map((r) => [r.id, r.n])
  );
  const giftsByPerson = new Map();
  for (const i of q.all(
    `SELECT i.*, u.name AS holder_name
     FROM ideas i
     JOIN members m ON m.person_id = i.person_id AND m.user_id = ?
     LEFT JOIN users u ON u.id = i.holder_id
     WHERE i.status IN ('reserved', 'given') AND ${ideaSeen()}
     ORDER BY i.event IS NULL, i.event, i.created_at, i.rowid`,
    user.id, user.id
  )) {
    giftsByPerson.set(i.person_id, [...(giftsByPerson.get(i.person_id) || []), i]);
  }

  const myShares = mySharesMap(user.id);
  const people = members.map((p) => {
    const gifts = (giftsByPerson.get(p.id) || []).map((i) => ({
      id: i.uuid,
      title: i.title,
      event: i.event || 'autre',
      eventTitle: eventTitleOf(i.event, customByKey),
      status: i.status,
      progress: i.progress,
      mine: i.holder_id === user.id,
      holder: i.holder_name || null,
      shared: !!i.shared,
      feedback: i.feedback,
      paid: i.holder_id === user.id ? i.paid : null,
      ...costOf(i, user, myShares),
    }));
    const spent = round2(gifts.reduce((n, g) => n + (g.spent || 0), 0));
    const planned = round2(gifts.reduce((n, g) => n + (g.planned || 0), 0));
    const total = round2(spent + planned);
    const budget = p.person_budget ?? null;
    return {
      id: p.uuid,
      name: p.name,
      relation: p.relation,
      relationLabel: RELATIONS[p.relation] || RELATIONS.autre,
      isChild: p.relation === 'enfant' || p.relation === 'petit-enfant',
      birthday: p.birthday || null,
      birthYear: p.birth_year ?? null,
      palette: p.palette,
      budget,
      spent,
      planned,
      total,
      left: budget != null ? round2(budget - total) : null,
      foreign: gifts.filter((g) => g.foreign).length,
      keptCount: keptMap.get(p.id) || 0,
      wishesCount: wishMap.get(p.id) || 0,
      gifts,
    };
  });

  const allGifts = people.flatMap((p) => p.gifts);
  const spent = round2(people.reduce((n, p) => n + p.spent, 0));
  const planned = round2(people.reduce((n, p) => n + p.planned, 0));
  const total = round2(spent + planned);
  const hasEventBudget = events.some((e) => e.budget != null);
  const hasPersonBudget = people.some((p) => p.budget != null);
  const byStage = { chosen: 0, bought: 0, wrapped: 0, given: 0 };
  for (const g of allGifts) {
    if (g.status === 'given') byStage.given++;
    else if (Object.hasOwn(byStage, g.progress)) byStage[g.progress]++;
  }

  return {
    currency: user.currency,
    totals: {
      spent,
      planned,
      total,
      budgetEvents: hasEventBudget ? round2(events.reduce((n, e) => n + (e.budget || 0), 0)) : null,
      budgetPeople: hasPersonBudget ? round2(people.reduce((n, p) => n + (p.budget || 0), 0)) : null,
      foreign: allGifts.filter((g) => g.foreign).length,
      giftsCount: allGifts.length,
      byStage,
      childrenCount: people.filter((p) => p.isChild).length,
      peopleCount: people.length,
    },
    events,
    people,
  };
}

export function setPersonBudget(user, personUuid, value) {
  const p = q.one('SELECT p.id FROM people p JOIN members m ON m.person_id = p.id WHERE p.uuid = ? AND m.user_id = ?', String(personUuid), user.id);
  if (!p) throw new HttpError(404, 'Proche introuvable.');
  const amount = amountOf(value, 'Écris le budget en chiffres, par exemple 100.');
  if (amount) q.run('INSERT INTO person_budgets (user_id, person_id, amount) VALUES (?, ?, ?) ON CONFLICT (user_id, person_id) DO UPDATE SET amount = excluded.amount', user.id, p.id, amount);
  else q.run('DELETE FROM person_budgets WHERE user_id = ? AND person_id = ?', user.id, p.id);
}
