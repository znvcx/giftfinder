// Petits outils d'interface : échappement, français, icônes, notifications.
import { getCfg } from './runtime-config.js';
import { paper, bow, stretch, palette } from './paper.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** « de Léa », « d'Anna » (texte brut, à échapper). */
export const de = (name) => (/^[aeiouyhàâäéèêëîïôöùûü]/i.test(name) ? `d’${name}` : `de ${name}`);
/** « a parlé de » + « un voyage » → ['a parlé', 'd’un voyage']. Les autres verbes ne changent pas. */
export const verbAnd = (verb, text) => (verb.endsWith(' de') ? [verb.slice(0, -3), ofThing(text)] : [verb, text]);
const ofThing = (text) =>
  /^les /.test(text) ? `des ${text.slice(4)}` : /^le /.test(text) ? `du ${text.slice(3)}` : /^[aeiouyàâäéèêëîïôöùûüœ]/i.test(text) ? `d’${text}` : `de ${text}`;
export const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
export const inDays = (n) => (n === 0 ? 'aujourd’hui' : n === 1 ? 'demain' : `dans ${n} jours`);
export const listWords = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} et ${a.at(-1)}`);
export const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);

export const dayMonth = (mmdd) => {
  const [m, d] = mmdd.split('-').map(Number);
  return new Date(2024, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
};
export const money = (a, b, currency) => {
  const f = (n, digits = Number.isInteger(n) ? 0 : 2) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  if (b == null) return '';
  if (b === 0) return 'Gratuit';
  return a && a !== b ? `${a} à ${f(b)}` : f(b);
};
/** Un montant seul : « 45 € », « 24,90 € ». */
export const amount = (n, currency) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
export const agoDate = (s) => new Date(`${String(s).replace(' ', 'T')}Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

// ---------------------------------------------------------------- icônes (traits, 24×24)

const P = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.500h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.500-3.500"/>',
  heart: '<path d="M12 20C5 15.500 3 12 3.500 8.500 4.200 4.500 9.500 3.500 12 7.500c2.500-4 7.800-3 8.500 1 .5 3.500-1.500 7-8.500 11.500z"/>',
  moon: '<path d="M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z"/>',
  phone: '<rect x="6.500" y="2.500" width="11" height="19" rx="2"/><path d="M12 7v7m-3-3 3 3 3-3"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  dots: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g>',
  down: '<path d="m6 9 6 6 6-6"/>',
  camera: '<path d="M4 8h3.500l1.500-2.500h6L16.500 8H20v11H4z"/><circle cx="12" cy="13" r="3.300"/>',
  chat: '<path d="M4 5h16v11H11l-4.500 4v-4H4z"/>',
  pin: '<path d="M9 3.500h6l-1 6 3.500 4h-11l3.500-4zM12 13.500V21"/>',
  calendar: '<rect x="3.500" y="5" width="17" height="15.500" rx="1.500"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
  lock: '<rect x="5" y="11" width="14" height="9.500" rx="1.500"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  undo: '<path d="M4 9h11a5 5 0 0 1 0 10H9M4 9l4-4M4 9l4 4"/>',
  gear: '<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  user: '<circle cx="12" cy="8.500" r="4"/><path d="M4.500 20.500c1.200-3.800 4-5.500 7.500-5.500s6.300 1.700 7.500 5.500"/>',
  users: '<circle cx="9" cy="8.500" r="3.500"/><path d="M2.500 20c1-3.300 3.500-4.800 6.500-4.800s5.500 1.500 6.500 4.800"/><circle cx="17" cy="9.500" r="2.800"/><path d="M17.500 15.500c2.200.300 3.800 1.600 4.500 4.200"/>',
  shield: '<path d="M12 3 4.500 6v5.500c0 4.600 3.200 8.200 7.500 9.500 4.300-1.300 7.500-4.900 7.500-9.500V6z"/>',
  logout: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
  pencil: '<path d="M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19z"/><path d="m14 6.500 3.500 3.500"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13"/>',
  external: '<path d="M14 4h6v6m0-6-9 9M18 14v6H4V6h6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  cards: '<rect x="6.500" y="3.500" width="11" height="15" rx="1.500"/><path d="M4 7v12.500a1.500 1.500 0 0 0 1.500 1.500H15"/>',
  gift: '<path d="M4 11h16v9H4zM3 7.500h18V11H3zM12 7.500V20M12 7.500C9 7.500 7 6.500 7 5s3-2.500 5 2.500c2-5 5-4 5-2.500s-2 2.500-5 2.500"/>',
  eye: '<path d="M3 3l18 18M10 6a9 9 0 0 1 11.500 6 13 13 0 0 1-3 4M6.500 8A13 13 0 0 0 2.500 12 10 10 0 0 0 15 18"/>',
};
export const icon = (name) => `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

/** Logo : une étiquette et son fil. */
export const wordmark = (name) =>
  `<svg class="brand-mark" viewBox="0 0 40 32" aria-hidden="true"><path d="M11 3h26v26H11L2 16z" fill="currentColor"/><circle cx="12" cy="16" r="3" fill="var(--sol)"/></svg><span class="brand-name">${esc(name)}</span>`;

/** Le paquet d'une personne : son papier, le ruban, le nœud, l'étiquette. */
export function parcel(p) {
  const rib = `style="--rib:${palette(p.palette).r}"`;
  return `${paper(p, { scale: 0.82 })}<span class="rib rib-v" ${rib}></span><span class="rib rib-h" ${rib}></span>${bow(p)}${nameTag(p)}`;
}
export const nameTag = (p, el = 'span', under = '') =>
  `<span class="tag"><${el} class="tag-name" style="--w:${stretch(p.name)}">${esc(p.name)}</${el}>${under ? `<span class="tag-sub">${esc(under)}</span>` : ''}</span>`;

// ---------------------------------------------------------------- menus et volets

/** Une entrée de menu : attr porte l'action (« data-edit »). */
export const menuItem = (attr, name, label, danger = false) => `<button type="button" ${attr}${danger ? ' class="is-danger"' : ''}>${icon(name)}${esc(label)}</button>`;
/** Les actions secondaires, rangées derrière un bouton. about : ce que le menu concerne, lu à voix haute. app.js ferme les menus ouverts. */
export const menu = (items, about, label = 'Plus d’actions') => {
  const list = items.filter(Boolean);
  return list.length ? `<details class="drop"><summary class="icon-btn" title="${esc(label)}" aria-label="${esc(`${label} : ${about}`)}">${icon('dots')}</summary><div class="drop-pop">${list.join('')}</div></details>` : '';
};
/** Une ligne qui s'ouvre : titre, résumé, puis le contenu. open : ensemble des clés dépliées, tenu à jour par keepFolds. */
export const fold = (key, title, sum, body, open = new Set()) => `<details class="fold" data-fold="${esc(key)}" ${open.has(key) ? 'open' : ''}><summary><span class="fold-title">${title}</span>${sum ? `<span class="fold-sum">${sum}</span>` : ''}${icon('down')}</summary><div class="fold-in">${body}</div></details>`;
/** Retient les volets ouverts, pour les retrouver après un nouveau dessin. */
export const keepFolds = (root, open) =>
  root.addEventListener('toggle', (e) => {
    const { fold: key } = e.target.dataset;
    if (key) open[e.target.open ? 'add' : 'delete'](key);
  }, true);

// ---------------------------------------------------------------- notifications

export function toast(message, { kind = 'info', action, onAction, ms = getCfg('toastDurationMs', 4500) } = {}) {
  const box = document.getElementById('toasts');
  // Sous une fenêtre ouverte, le message serait caché et son bouton inerte : il s'affiche dedans.
  ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(box);
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  el.querySelector('button')?.addEventListener('click', () => {
    el.remove();
    onAction();
  });
  box.replaceChildren();
  box.append(el);
  setTimeout(() => el.remove(), ms);
}
export const toastError = (err) => toast(err?.message || String(err), { kind: 'error', ms: 7000 });

/** Lance une action liée à un bouton : bouton bloqué pendant l'attente, erreur affichée. Renvoie undefined si elle échoue. */
export async function busy(btn, fn) {
  if (btn?.getAttribute('aria-disabled') === 'true') return undefined;
  btn?.setAttribute('aria-disabled', 'true');
  btn?.classList.add('is-busy');
  try {
    return await fn();
  } catch (err) {
    toastError(err);
    return undefined;
  } finally {
    btn?.removeAttribute('aria-disabled');
    btn?.classList.remove('is-busy');
  }
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
export const appUrl = (hash) => `${location.origin}${location.pathname}${hash}`;

/** Petite fenêtre (élément <dialog>) : renvoie l'élément, fermé par Échap, le fond ou [data-close]. */
export function dialog(html, label) {
  const d = document.createElement('dialog');
  d.className = 'dialog';
  d.setAttribute('aria-label', label);
  d.innerHTML = `<button type="button" class="icon-btn dialog-x" data-close aria-label="Fermer">${icon('x')}</button>${html}`;
  d.addEventListener('click', (e) => (e.target === d || e.target.closest('[data-close]')) && d.close());
  d.addEventListener('close', () => {
    const box = d.querySelector('#toasts');
    if (box) (document.querySelector('dialog[open]') || document.body).append(box);
    d.remove();
  });
  document.body.append(d);
  d.showModal();
  return d;
}

/** Options d'une liste déroulante : tout l'arbre des goûts, par grande famille. except : branche à laisser de côté. */
export function treeOptions(tree, selected, except) {
  const option = (n, depth) => (n.id === except ? '' : `<option value="${esc(n.id)}" ${n.id === selected ? 'selected' : ''}>${'\u2003'.repeat(depth)}${esc(n.label)}</option>${n.children.map((c) => option(c, depth + 1)).join('')}`);
  return tree.filter((r) => r.id !== except).map((r) => `<optgroup label="${esc(r.label)}">${option(r, 0)}</optgroup>`).join('');
}

/** Demande de confirmation ; résout à true si la personne accepte. */
export function confirmBox(question, yes) {
  return new Promise((resolve) => {
    const d = dialog(`<p class="ask">${esc(question)}</p><div class="row"><button type="button" class="btn btn-main" data-yes>${esc(yes)}</button><button type="button" class="btn" data-close>Annuler</button></div>`, 'Confirmation');
    $('[data-yes]', d).addEventListener('click', () => {
      resolve(true);
      d.close();
    });
    d.addEventListener('close', () => resolve(false));
  });
}

/** Le détail d'une ligne, dans un panneau : à droite sur ordinateur, en bas sur téléphone. Rend { box, draw, close }. */
export function sheet(label, onClose = () => {}) {
  const d = dialog('<div class="sheet-in"></div>', label);
  d.classList.add('sheet');
  const box = $('.sheet-in', d);
  d.addEventListener('click', (e) => e.target.closest('a[href^="#"]') && d.close());
  d.addEventListener('close', onClose);
  return {
    box,
    close: () => d.close(),
    draw: (html) => {
      const had = box.contains(document.activeElement);
      box.innerHTML = html;
      if (had) (box.querySelector('.btn, button') || d).focus({ preventScroll: true });
    },
  };
}
/** Une ligne à toucher : un titre, une précision au plus, un état. attr dit ce qu'elle ouvre ; href en fait un lien. */
export const line = ({ attr = '', href = '', pic = '', title, note = '', state = '', on = false }) => {
  const inner = `${pic}<span class="line-text"><b>${title}</b>${note ? `<small>${note}</small>` : ''}</span>${state ? `<span class="line-state ${on ? 'is-on' : ''}">${state}</span>` : ''}${icon('right')}`;
  return href ? `<a class="line" href="${href}" ${attr}>${inner}</a>` : `<button type="button" class="line" ${attr}>${inner}</button>`;
};
