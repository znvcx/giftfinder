// Du choix au déballage : pour quelle fête, où on en est, combien, à plusieurs, et l'accueil reçu.
// Rien de tout cela n'est jamais montré à la personne concernée.
import { q, tx } from '../db/index.js';
import { HttpError, cleanText, jsonParse } from '../lib/util.js';
import { CATALOGUE } from '../data/catalogue.js';
import { addBelonging, setTaste, spotTopics } from './learn.js';
import { inferTopics } from './clues.js';
import { parsePrice } from './links.js';
import { GRACE, daysTo, eventsOf } from './people.js';

const STATUSES = ['new', 'kept', 'reserved', 'given', 'dismissed', 'owned'];
const PROGRESS = ['chosen', 'bought', 'wrapped'];
export const REASONS = { price: 'trop cher', style: 'pas son style', plain: 'trop banal', seen: 'déjà vu' };
export const FEEDBACK = { love: 'coup de cœur', good: 'bien accueilli', meh: 'accueil tiède', swapped: 'échangé', unknown: 'accueil inconnu' };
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
  const i = q.one(`${ideaSql} AND i.uuid = ?`, p.id, String(id));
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
      i = findIdea(p, id);
    }
    if (!holds && ['event', 'progress', 'paid', 'shared', 'card'].some((k) => b[k] !== undefined)) throw new HttpError(400, 'Dis d’abord que tu t’occupes de ce cadeau.');
    const set = (column, value) => q.run(`UPDATE ideas SET ${column} = ? WHERE uuid = ?`, value, i.uuid);
    if (b.event !== undefined) set('event', oneOf(['autre', i.event, ...eventsOf(p, { past: true }).map((e) => e.event)], String(b.event), 'Fête'));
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
export function setShare(p, user, id, value) {
  const i = findIdea(p, id);
  if (!i.shared || i.status !== 'reserved') throw new HttpError(409, 'Ce cadeau n’est pas, ou plus, un cadeau commun.');
  const amount = amountOf(value, 'Écris ta part en chiffres, par exemple 20.');
  if (amount) q.run('INSERT INTO gift_shares (idea, user_id, amount) VALUES (?, ?, ?) ON CONFLICT (idea, user_id) DO UPDATE SET amount = excluded.amount', i.uuid, user.id, amount);
  else q.run('DELETE FROM gift_shares WHERE idea = ? AND user_id = ?', i.uuid, user.id);
}

export const sharesOf = (idea, userId) =>
  q.all('SELECT s.amount, s.user_id, u.name FROM gift_shares s JOIN users u ON u.id = s.user_id WHERE s.idea = ? ORDER BY s.rowid', idea).map((s) => ({ name: s.name, amount: s.amount, me: s.user_id === userId }));

/** La date de l'anniversaire change : les cadeaux prévus pour le prochain suivent. */
export function moveBirthday(p, birthday) {
  const next = (x) => eventsOf(x).find((e) => e.kind === 'anniversaire')?.event;
  const before = next(p);
  if (before) q.run("UPDATE ideas SET event = ? WHERE person_id = ? AND event = ? AND status = 'reserved'", next({ ...p, birthday }) || 'autre', p.id, before);
}

// ---------------------------------------------------------------- le tableau des fêtes

/** Ce qu'un cadeau coûte à ce compte, dans sa devise. foreign : prix connu dans une autre devise, donc pas compté. */
function costOf(i, user) {
  if (i.shared) {
    const mine = sharesOf(i.uuid, user.id).find((s) => s.me)?.amount || 0;
    if (!mine) return {};
    if (i.currency !== user.currency) return { foreign: true };
    return i.progress === 'chosen' && i.status === 'reserved' ? { planned: mine } : { spent: mine };
  }
  if (i.holder_id !== user.id) return {};
  if (i.paid != null) return { spent: i.paid };
  if (i.price_max == null) return {};
  return i.currency === user.currency ? { planned: i.price_max } : { foreign: true };
}

/** Chaque fête, et pour chacun : ce qui est prévu, où ça en est, ce que ça coûte. */
export function board(user) {
  const people = q.all('SELECT p.* FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? ORDER BY p.name COLLATE NOCASE', user.id);
  const held = new Map();
  for (const i of q.all(
    `SELECT i.*, u.name AS holder_name FROM ideas i JOIN members m ON m.person_id = i.person_id AND m.user_id = ? LEFT JOIN users u ON u.id = i.holder_id
     WHERE i.status IN ('reserved', 'given') AND i.event IS NOT NULL ORDER BY i.created_at, i.rowid`,
    user.id
  )) {
    const key = `${i.person_id} ${i.event}`;
    held.set(key, [...(held.get(key) || []), i]);
  }
  const waiting = new Map(q.all("SELECT i.person_id AS id, COUNT(*) AS n FROM ideas i JOIN members m ON m.person_id = i.person_id AND m.user_id = ? WHERE i.status = 'kept' AND i.withdrawn = 0 GROUP BY i.person_id", user.id).map((r) => [r.id, r.n]));
  const row = (p, e) => ({
    person: { id: p.uuid, name: p.name },
    on: e.on || null,
    in: e.in ?? null,
    kept: waiting.get(p.id) || 0,
    gifts: (held.get(`${p.id} ${e.event}`) || []).map((i) => ({
      id: i.uuid,
      title: i.title,
      status: i.status,
      progress: i.progress,
      mine: i.holder_id === user.id,
      holder: i.holder_name || null,
      shared: !!i.shared,
      feedback: i.feedback,
      paid: i.holder_id === user.id ? i.paid : null,
      ...costOf(i, user),
    })),
  });
  const section = (key, kind, rows, extra = {}) => {
    const gifts = rows.flatMap((r) => r.gifts);
    const sum = (k) => Math.round(gifts.reduce((n, g) => n + (g[k] || 0), 0) * 100) / 100;
    return { key, kind, ...extra, rows, spent: sum('spent'), planned: sum('planned'), foreign: gifts.filter((g) => g.foreign).length };
  };
  const noels = eventsOf({ birthday: null }, { past: true }).map((e) => {
    const rows = people.map((p) => row(p, e));
    const budget = q.one('SELECT amount FROM event_budgets WHERE user_id = ? AND event = ?', user.id, e.event)?.amount ?? null;
    // Un Noël passé ne garde que les cadeaux faits : plus rien n'y est « à trouver ».
    return section(e.event, 'noel', e.in < 0 ? rows.filter((r) => r.gifts.length) : rows, { on: e.on, in: e.in, budget });
  });
  const birthdays = people
    .flatMap((p) => eventsOf(p, { past: true }).filter((e) => e.kind === 'anniversaire').map((e) => row(p, e)))
    .filter((r) => r.in >= 0 || r.gifts.length)
    .sort((a, b) => a.in - b.in);
  const others = people
    .map((p) => row(p, { event: 'autre' }))
    .map((r) => ({ ...r, gifts: r.gifts.filter((g) => g.status === 'reserved') }))
    .filter((r) => r.gifts.length);
  return {
    currency: user.currency,
    sections: [...noels, section('anniversaires', 'anniversaire', birthdays), section('autres', 'autre', others)].filter((s) => s.rows.length),
  };
}

export function setBudget(user, event, value) {
  if (!eventsOf({ birthday: null }, { past: true }).some((e) => e.event === event)) throw new HttpError(400, 'Fête invalide.');
  const amount = amountOf(value, 'Écris le budget en chiffres, par exemple 300.');
  if (amount) q.run('INSERT INTO event_budgets (user_id, event, amount) VALUES (?, ?, ?) ON CONFLICT (user_id, event) DO UPDATE SET amount = excluded.amount', user.id, event, amount);
  else q.run('DELETE FROM event_budgets WHERE user_id = ? AND event = ?', user.id, event);
}

// ---------------------------------------------------------------- relances de l'accueil

/** Ce qu'il reste à dire des cadeaux dont ce compte s'est occupé : « offert ? », puis « ça lui a plu ? ». */
export function followUps(user) {
  const out = [];
  for (const i of q.all(
    `SELECT i.uuid, i.title, i.status, i.event, date(i.updated_at) AS since, p.uuid AS person, p.name FROM ideas i JOIN people p ON p.id = i.person_id
     JOIN members m ON m.person_id = p.id AND m.user_id = i.holder_id
     WHERE i.holder_id = ? AND (i.status = 'reserved' OR (i.status = 'given' AND i.feedback IS NULL)) ORDER BY i.updated_at DESC`,
    user.id
  )) {
    const on = i.event?.includes(':') ? i.event.split(':')[1] : null;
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
