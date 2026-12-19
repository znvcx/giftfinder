// Onglet « Idées » : demander, trier, garder, réserver, offrir.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, icon, $, money, toast, busy, agoDate } from '../ui.js';
import { tellLearned } from '../notes.js';
import { wishFields, bindWish, wishPicture, wishLink, criteriaField, criteriaList, editCriteria } from '../wish.js';
import { paper, bow } from '../paper.js';

const BUDGETS = [
  ['', 'Peu importe', null, null],
  ['1', 'Moins de 25', null, 25],
  ['2', '25 à 50', 25, 50],
  ['3', '50 à 100', 50, 100],
  ['4', 'Plus de 100', 100, null],
];
const KINDS = [['', 'Au choix'], ['objet', 'Un objet'], ['experience', 'Une expérience'], ['maison', 'Fait maison']];
const KIND_NAME = { objet: '', experience: 'À vivre', maison: 'Fait maison' };

const NOTICES = {
  none: 'Aucun moteur IA n’est branché : ces idées viennent du catalogue intégré, classé d’après les goûts connus.',
  quota: 'Ta limite d’IA du jour est atteinte : ces idées viennent du catalogue intégré. Elle repart demain.',
  budget: 'Le budget IA du mois est atteint : ces idées viennent du catalogue intégré.',
  error: 'Le moteur IA n’a pas répondu : ces idées viennent du catalogue intégré. Réessaie dans un moment.',
  empty: 'Le moteur IA n’a proposé que des choses déjà connues : ces idées viennent du catalogue intégré.',
};

// La dernière demande, gardée par personne le temps de la visite.
const asked = new Map();

export async function mount(root, ctx) {
  const { id } = ctx;
  let { ideas } = await api.get(`/people/${id}/ideas`);
  let notice = '';
  let fresh = false;
  const last = asked.get(id) || { occasion: 'Noël', budget: '', kind: '', wish: '' };
  const choice = (name, rows, value) =>
    `<div class="seg" role="radiogroup" aria-label="${name === 'budget' ? 'Budget' : 'Genre de cadeau'}">${rows.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;

  root.innerHTML = `
    <section class="asked" data-asked></section>
    <p class="jot-out" role="status" data-learned></p>
    <form class="ask-form" data-ask>
      <div class="ask-row">
        <label class="field"><span>Pour quelle occasion ?</span><input name="occasion" list="occasions" maxlength="60" value="${esc(last.occasion)}" autocomplete="off"><datalist id="occasions"><option value="Noël"><option value="Anniversaire"><option value="Remerciement"><option value="Crémaillère"><option value="Sans raison"></datalist></label>
        <label class="field field-wide"><span>Une précision ? (facultatif)</span><input name="wish" maxlength="300" value="${esc(last.wish)}" placeholder="Quelque chose à faire ensemble, pas trop encombrant…" autocomplete="off"></label>
      </div>
      <div class="ask-row">
        <div class="field"><span>Budget en ${esc(state.me.user.currency)}</span>${choice('budget', BUDGETS, last.budget)}</div>
        <div class="field"><span>Genre de cadeau</span>${choice('kind', KINDS, last.kind)}</div>
      </div>
      <button class="btn btn-main btn-big">${icon('gift')}<span>Trouver des idées</span></button>
    </form>
    <div data-out aria-live="polite"></div>
    <section class="block" data-saved></section>`;
  const out = $('[data-out]', root);
  const saved = $('[data-saved]', root);
  const askedBox = $('[data-asked]', root);
  let writing = false;
  let wishForm = null;

  const links = (i) => `<a class="link" href="https://www.google.com/search?q=${encodeURIComponent(i.search || i.title)}" target="_blank" rel="noopener noreferrer">Chercher en ligne${icon('external')}</a>`;
  const facts = (i) => [money(i.priceMin, i.priceMax, i.currency), KIND_NAME[i.kind]].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');
  const basis = (i) => (i.basedOn.length ? `<p class="idea-from">D’après : ${esc(i.basedOn.join(', '))}.</p>` : '');

  const proposal = (i, n) => `<li class="idea" data-id="${i.id}" style="--n:${n}">
      ${fresh ? `<span class="wrap wrap-l">${paper(ctx.p)}</span><span class="wrap wrap-r">${paper(ctx.p)}</span>${bow(ctx.p)}` : ''}
      <div class="idea-main"><h3 class="idea-title">${esc(i.title)}</h3>
        ${i.why ? `<p class="idea-why">${esc(i.why)}</p>` : ''}${basis(i)}
        <p class="idea-facts">${facts(i)}${links(i)}</p></div>
      <div class="idea-do">
        <button type="button" class="btn btn-main btn-sm" data-to="kept">Garder</button>
        <button type="button" class="btn btn-sm" data-to="owned">L’a déjà</button>
        <button type="button" class="btn btn-sm" data-to="dismissed">Écarter</button>
      </div></li>`;

  const keeper = (i) => {
    const other = i.holder && !i.mine;
    const actions =
      i.status === 'given'
        ? i.mine || !i.holder ? '<button type="button" class="link" data-to="kept">Pas encore offert</button>' : ''
        : other
          ? ''
          : i.status === 'reserved'
            ? '<button type="button" class="btn btn-sm btn-main" data-to="given">C’est offert</button><button type="button" class="btn btn-sm" data-to="kept">Finalement non</button>'
            : `<button type="button" class="btn btn-sm btn-main" data-to="reserved">Je m’en occupe</button>${i.wished ? '<button type="button" class="btn btn-sm" data-to="owned">L’a déjà</button>' : ''}${i.wished === 'self' ? '' : `<button type="button" class="icon-btn" data-to="dismissed" aria-label="Retirer ${esc(i.title)}">${icon('trash')}</button>`}`;
    const criteria = i.status === 'given' ? '' : '<button type="button" class="btn btn-sm" data-criteria>Critères</button>';
    const who = i.status === 'reserved' ? (i.mine ? 'Tu t’en occupes' : `${i.holder} s’en occupe`) : i.status === 'given' ? `Offert par ${i.mine ? 'toi' : i.holder || 'un proche'}, ${agoDate(i.date)}` : '';
    return `<li class="kept kept-${i.status}" data-id="${i.id}">${wishPicture(id, i)}<div class="kept-main"><h3>${esc(i.title)}</h3><p class="idea-facts">${who ? `<b>${esc(who)}</b>` : ''}${i.status === 'given' ? '' : (i.wished === 'self' ? `<span>Demandé par ${esc(ctx.p.name)} en personne</span>` : '') + facts(i) + wishLink(i) + links(i)}</p>${i.details && i.status !== 'given' ? `<p class="wish-details">${esc(i.details)}</p>` : ''}${i.status === 'given' ? '' : criteriaList(i.criteriaSelf, `Critères écrits par ${ctx.p.name}`) + criteriaList(i.criteria)}${i.withdrawn && i.status !== 'given' ? `<p class="idea-from">${esc(ctx.p.name)} a retiré cette demande de sa liste.</p>` : ''}</div><div class="idea-do">${criteria}${actions}</div></li>`;
  };

  function paint() {
    const news = ideas.filter((i) => i.status === 'new');
    out.innerHTML = `${notice ? `<p class="notice">${notice}</p>` : ''}${news.length ? `<ul class="ideas ${fresh ? 'ideas-in' : ''}">${news.map(proposal).join('')}</ul><p class="after">Les prix sont des estimations. Rien ne te convient ? Change la précision ou le budget et relance : les idées déjà vues ne reviennent pas.</p>` : ''}`;
    const mine = (s) => ideas.filter((i) => i.status === s && (s === 'given' || !i.wished));
    const wishes = ideas.filter((i) => i.wished && (i.status === 'kept' || i.status === 'reserved')).sort((a, b) => (a.status === 'reserved') - (b.status === 'reserved') || (a.wished === 'others') - (b.wished === 'others'));
    askedBox.innerHTML = `${wishes.length ? `<h2 class="h2">Cadeaux demandés</h2><ul class="keeps">${wishes.map(keeper).join('')}</ul>` : ''}${
      writing
        ? `<form class="inline-form wish-form" data-wish><label class="field"><span>Qu’est-ce que ${esc(ctx.p.name)} aimerait recevoir ?</span><input name="title" maxlength="140" autocomplete="off" required placeholder="Une idée vague, ou un titre exact"></label><button class="btn">Ajouter</button>${wishFields()}</form>`
        : `<button type="button" class="link" data-write-wish>${icon('plus')}Noter un cadeau demandé</button>`
    }`;
    wishForm = writing ? bindWish($('[data-wish]', askedBox), 'title') : null;
    const group = (t, rows) => (rows.length ? `<h2 class="h2">${t}</h2><ul class="keeps">${rows.map(keeper).join('')}</ul>` : '');
    saved.innerHTML = `${group('Gardées', [...mine('reserved'), ...mine('kept')])}${group('Déjà offerts', mine('given'))}
      <form class="inline-form wish-form" data-own><label class="field"><span>Tu as déjà une idée ?</span><input name="title" maxlength="140" autocomplete="off" required placeholder="Un cours de poterie"></label><button class="btn">Garder cette idée</button><details class="wish-more"><summary>Ajouter des critères</summary><div class="wish-fields">${criteriaField()}</div></details></form>`;
  }
  paint();

  $('[data-ask]', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const [, , min, max] = BUDGETS.find(([v]) => v === f.budget.value);
    asked.set(id, { occasion: f.occasion.value, budget: f.budget.value, kind: f.kind.value, wish: f.wish.value });
    const btn = $('.btn-main', f);
    busy(btn, async () => {
      out.innerHTML = `<div class="wait"><span class="wait-paper">${paper(ctx.p)}</span><p>${state.me.ai.available ? 'L’IA relit les goûts, le carnet et ce qui a déjà été offert. Compte une vingtaine de secondes.' : 'Recherche dans le catalogue…'}</p></div>`;
      let r;
      try {
        r = await api.post(`/people/${id}/ideas`, { occasion: f.occasion.value, wish: f.wish.value, kind: f.kind.value || null, min, max });
      } catch (err) {
        paint();
        throw err;
      }
      ideas = r.ideas;
      notice = r.found ? NOTICES[r.notice] || '' : ctx.p.likes ? 'Plus rien de neuf avec ces critères. Élargis le budget, ou précise d’autres goûts.' : `Il manque des goûts pour choisir. <a href="#/p/${id}/trier">Trie quelques cartes</a>, puis reviens ici.`;
      if (['none', 'error'].includes(r.notice) && state.me.instance.userKeys && r.found) notice += ' <a href="#/compte">Régler mon moteur IA</a>';
      fresh = r.found > 0;
      paint();
      fresh = false;
      if (r.found) out.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      const me = await api.get('/auth/me').catch(() => null);
      if (me) state.me = me;
    });
  });

  const DONE = { kept: 'Idée gardée.', owned: 'Noté : ne sera plus proposé.', dismissed: 'Idée écartée.', reserved: 'C’est noté, les autres voient que tu t’en occupes.', given: 'Offert. Ce cadeau ne sera plus proposé.' };
  const move = async (idea, status, btn) => {
    const before = ideas.find((i) => i.id === idea)?.status || 'new';
    await busy(btn, async () => {
      const r = await api.patch(`/people/${id}/ideas/${idea}`, { status });
      ideas = r.ideas;
      ctx.update(r.person);
      paint();
      toast(DONE[status] || 'C’est annulé.', status === 'new' ? {} : { action: 'Annuler', onAction: () => move(idea, before) });
    });
  };
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-write-wish]')) {
      writing = true;
      paint();
      return $('[data-wish] input', root).focus();
    }
    const c = e.target.closest('[data-criteria]');
    if (c) {
      return editCriteria(id, ideas.find((i) => i.id === c.closest('[data-id]').dataset.id), `Visibles des proches qui complètent ce profil, jamais de ${ctx.p.name}.`, (r) => {
        ideas = r.ideas;
        paint();
      });
    }
    const b = e.target.closest('[data-to]');
    if (b) move(b.closest('[data-id]').dataset.id, b.dataset.to, b);
    return undefined;
  });
  root.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-own], [data-wish]');
    if (!f) return;
    const wish = f.matches('[data-wish]');
    e.preventDefault();
    busy($('button', f), async () => {
      const r = await api.post(`/people/${id}/${wish ? 'wishes' : 'ideas/own'}`, wish ? wishForm.body() : { title: f.title.value, criteria: f.criteria.value });
      ideas = r.ideas;
      ctx.update(r.person);
      writing = false;
      paint();
      if (wish) tellLearned($('[data-learned]', root), id, 'Ajouté aux cadeaux demandés.', r, ctx.update);
      else toast(DONE.kept);
    });
  });
}
