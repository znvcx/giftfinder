// « Trier des cartes » : une question à la fois, et le papier qui se remplit à côté.
import { api } from '../api.js';
import { esc, icon, $, nameTag, toastError, plural } from '../ui.js';
import { paper, motif, palette } from '../paper.js';

// Les mêmes réponses, à la même place, sur toutes les cartes : on répond sans relire les boutons.
const ANSWERS = [['no', 'Non'], ['skip', 'Bof'], ['depends', 'Ça dépend'], ['yes', 'Oui'], ['love', 'Avec plaisir'], ['have', 'L’a déjà', 'Je l’ai déjà']];

export async function render(root, id) {
  const base = `/people/${id}`;
  const [{ person }, first] = await Promise.all([api.get(base), api.get(`${base}/cards`)]);
  const self = person.as === 'self';
  return mountCards(root, {
    p: person,
    cards: first.cards,
    base,
    self,
    title: self ? 'Est-ce que ça te plaît ?' : `Ça plairait à ${person.name} ?`,
    alt: `<p class="sort-alt"><a href="#/p/${id}/tastes">${self ? 'Écrire ce que j’aime' : 'Écrire ses goûts directement'}</a></p>`,
    foot: `<a class="btn" href="#/p/${id}${self ? '/tastes' : ''}">${self ? 'J’ai fini' : 'Voir le profil'}</a>`,
  });
}

/**
 * Pose le paquet de cartes. base : adresse du profil, ou du lien sans compte. limit, onEnd : s'arrêter après tant
 * de réponses. Renvoie de quoi tout retirer.
 */
export function mountCards(root, { p, cards, base, self, title, alt = '', foot, limit = Infinity, onEnd }) {
  let queue = cards;
  const past = [];
  let filling = null;
  let chain = Promise.resolve();

  root.innerHTML = `
    <div class="sort">
      <aside class="sort-side"><div class="sort-paper"></div><div class="sort-tag">${nameTag(p, 'span')}</div><p class="sort-count" role="status"></p></aside>
      <section class="sort-main">
        <h1 class="sort-h">${esc(title)}</h1>
        ${alt}
        <div class="deck"></div>
        <div class="answers"></div>
        ${self ? '' : '<button type="button" class="link" data-pass>Je ne sais pas</button>'}
        <div class="sort-foot"><button type="button" class="link" data-undo disabled>${icon('undo')}Revenir à la carte précédente</button>${foot}</div>
      </section>
    </div>`;
  const deck = $('.deck', root);
  const answers = $('.answers', root);

  const side = () => {
    $('.sort-paper', root).innerHTML = paper(p, { scale: 1.1 });
    $('.sort-count', root).textContent = limit < Infinity ? `Carte ${Math.min(past.length + 1, limit)} sur ${limit}` : p.likes ? plural(p.likes, 'goût connu', 'goûts connus') : 'Le papier est encore uni';
  };
  const ageText = (days) => {
    if (days >= 365) {
      const y = Math.floor(days / 365);
      return plural(y, 'an', 'ans');
    }
    const m = Math.max(1, Math.round(days / 30));
    return `${m} mois`;
  };
  const face = (c) => {
    const col = palette(p.palette);
    const reval = c.revalidate ? `<p class="face-reval">Déjà noté il y a ${ageText(c.ageDays)} · Toujours d’actualité ?</p>` : '';
    return `<article class="face${c.revalidate ? ' face-is-reval' : ''}" style="--bg:${col.bg};--a:${col.a}">
      <div class="face-art">${motif(c.root, col.a, col.b)}</div>
      <div class="face-text">${reval}<p class="face-path">${c.type === 'item' ? `Idée liée à : ${esc(c.path[0])}` : c.path.length ? esc(c.path.join(', ')) : 'Pour commencer large'}</p>
        <h2 class="face-title">${esc(c.label)}</h2>
        ${c.examples.length ? `<p class="face-ex">${esc(c.examples.join(', '))}</p>` : ''}</div>
      <span class="stamp stamp-no">Non</span><span class="stamp stamp-yes">Oui</span></article>`;
  };

  function paint(from = '') {
    const c = queue[0];
    $('[data-undo]', root).disabled = !past.length;
    if (!c) {
      deck.innerHTML = `<div class="face face-end"><h2 class="face-title">Plus de cartes</h2><p>${self ? 'Tu as fait le tour. ' : ''}Le détail se règle dans les goûts, et de nouvelles cartes arriveront avec eux.</p></div>`;
      answers.innerHTML = '';
      $('[data-pass]', root)?.setAttribute('hidden', '');
      return;
    }
    $('[data-pass]', root)?.removeAttribute('hidden');
    deck.innerHTML = `${queue[1] ? '<div class="face face-under" aria-hidden="true"></div>' : ''}${face(c)}`;
    if (from) $('article', deck).classList.add(from);
    answers.innerHTML = ANSWERS.map(([v, other, mine = other], i) => `<button type="button" class="ans ans-${v}" data-a="${v}"><span>${self ? mine : other}</span><kbd aria-hidden="true">${i + 1}</kbd></button>`).join('');
  }

  async function refill() {
    if (filling || queue.length > 3) return filling;
    filling = (async () => {
      try {
        // Attendre que les réponses soient enregistrées : les cartes suivantes en dépendent.
        await chain;
        const { cards } = await api.get(`${base}/cards?exclude=${queue.map((c) => c.key).join(',')}`);
        const was = queue.length;
        queue.push(...cards.filter((c) => !queue.some((x) => x.key === c.key)));
        if (!was && queue.length) paint();
      } catch (err) {
        toastError(err);
      } finally {
        filling = null;
      }
    })();
    return filling;
  }

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let moving = false;
  async function answer(a) {
    const c = queue[0];
    if (!c || moving || past.length >= limit) return undefined;
    moving = true;
    const el = $('article', deck);
    const yes = ['yes', 'love', 'have'].includes(a);
    if (!calm) {
      el.classList.add(a === 'skip' || a === 'depends' ? 'go-down' : yes ? 'go-right' : 'go-left');
      await new Promise((r) => setTimeout(r, 210));
    }
    queue.shift();
    past.push(c);
    if (past.length < limit) paint();
    moving = false;
    chain = chain.then(async () => {
      try {
        p = (await api.post(`${base}/cards`, { key: c.key, answer: a })).person;
        side();
      } catch (err) {
        toastError(err);
      }
    });
    if (past.length >= limit) return chain.then(onEnd);
    refill();
    return undefined;
  }
  function undo() {
    const c = past.pop();
    if (!c) return;
    queue.unshift(c);
    paint(calm ? '' : 'come-back');
    chain = chain.then(async () => {
      try {
        p = (await api.del(`${base}/cards`, { key: c.key })).person;
        side();
      } catch (err) {
        toastError(err);
      }
    });
  }

  answers.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const i = [...answers.children].indexOf(b);
    answer(b.dataset.a).then(() => answers.children[i]?.focus({ preventScroll: true }));
  });
  $('[data-pass]', root)?.addEventListener('click', () => answer('skip'));
  $('[data-undo]', root).addEventListener('click', undo);

  // Glisser la carte : à droite pour oui, à gauche pour non.
  let drag = null;
  deck.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('article');
    if (!el || moving || e.button) return;
    drag = { el, x: e.clientX, dx: 0, id: e.pointerId };
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
  });
  deck.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.dx = e.clientX - drag.x;
    drag.el.style.setProperty('--dx', `${drag.dx}px`);
    drag.el.style.setProperty('--yes', String(Math.max(0, Math.min(1, drag.dx / 110))));
    drag.el.style.setProperty('--no', String(Math.max(0, Math.min(1, -drag.dx / 110))));
  });
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { el, dx } = drag;
    drag = null;
    el.classList.remove('drag');
    if (e.type === 'pointerup' && Math.abs(dx) > 100) return answer(dx < 0 ? 'no' : 'yes');
    for (const v of ['--dx', '--yes', '--no']) el.style.removeProperty(v);
  };
  deck.addEventListener('pointerup', drop);
  deck.addEventListener('pointercancel', drop);

  const keys = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, dialog')) return;
    if (/^[1-6]$/.test(e.key)) answers.children[e.key - 1]?.click();
    else if (e.key === 'ArrowLeft') answer('no');
    else if (e.key === 'ArrowRight') answer('yes');
    else if (e.key === 'Backspace') undo();
  };
  document.addEventListener('keydown', keys);
  side();
  paint();
  return () => document.removeEventListener('keydown', keys);
}
