// Onglet « Idées » : demander, trier, garder, réserver, offrir.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, icon, $, $$, amount, money, toast, busy, agoDate, confirmBox, dialog, listWords } from '../ui.js';
import { tellLearned } from '../notes.js';
import { wishFields, bindWish, wishPicture, wishLink, criteriaField, criteriaList, editCriteria } from '../wish.js';
import { paper, bow } from '../paper.js';
import { STAGES, eventLabel, feedbackButtons, kindOf, openCard, options } from '../gifts.js';
import { photoStrip, openPhoto, pickPhoto, uploadPhoto } from '../photos.js';

const BUDGETS = [
  ['', 'Peu importe', null, null],
  ['1', 'Moins de 25', null, 25],
  ['2', '25 à 50', 25, 50],
  ['3', '50 à 100', 50, 100],
  ['4', 'Plus de 100', 100, null],
];
const KINDS = [['', 'Au choix'], ['objet', 'Un objet'], ['experience', 'Une expérience'], ['maison', 'Fait maison']];
const REASONS = { price: 'Trop cher', style: 'Pas son style', plain: 'Trop banal', seen: 'Déjà vu' };
const TWEAKS = { price: 'moins cher', plain: 'plus original', together: 'à faire ensemble' };
const LATE = 5; // à partir de là, une livraison n'arrive plus à temps
const KIND_NAME = { objet: '', experience: 'À vivre', maison: 'Fait maison' };

const NOTICES = {
  own_key: 'Ton compte demande ta propre clé pour utiliser l’IA : ces idées viennent du catalogue intégré.',
  none: 'Aucun moteur IA n’est branché : ces idées viennent du catalogue intégré, classé d’après les goûts connus.',
  quota: 'Ta limite d’IA du jour est atteinte : ces idées viennent du catalogue intégré. Elle repart demain.',
  budget: 'Le budget IA du mois est atteint : ces idées viennent du catalogue intégré.',
  error: 'Le moteur IA n’a pas répondu : ces idées viennent du catalogue intégré. Réessaie dans un moment.',
  empty: 'Le moteur IA n’a proposé que des choses déjà connues : ces idées viennent du catalogue intégré.',
};

/** « Qui voit cette idée ? » : tous les proches, ou seulement ceux qu'on coche. */
const viewerFields = (others, secret) => `<fieldset class="field who-sees"><legend>Qui voit cette idée ?</legend>
  <label class="tick"><input type="radio" name="sees" value="all" ${secret ? '' : 'checked'}><span>Tous les proches<small>Y compris ceux qui rejoindront ce profil plus tard.</small></span></label>
  <label class="tick"><input type="radio" name="sees" value="some" ${secret ? 'checked' : ''}><span>Seulement ceux que je coche<small>Aucune case cochée : toi uniquement.</small></span></label>
  <div class="who-list">${others.map((m) => `<label class="tick"><input type="checkbox" name="viewer" value="${esc(m.id)}" ${!secret || secret.viewers.includes(m.id) ? 'checked' : ''}><span>${esc(m.name)}</span></label>`).join('')}</div></fieldset>`;
/** null : tout le monde. */
const readViewers = (form) => (form.elements.sees?.value === 'some' ? $$('input[name="viewer"]:checked', form).map((x) => x.value) : null);

// La dernière demande, gardée par personne le temps de la visite.
const asked = new Map();

export async function mount(root, ctx) {
  const { id } = ctx;
  let { ideas } = await api.get(`/people/${id}/ideas`);
  let notice = '';
  const others = ctx.circle.filter((m) => !m.me);
  let fresh = false;
  const last = asked.get(id) || { occasion: kindOf(ctx.p.events[0].event) === 'noel' ? 'Noël' : 'Anniversaire', budget: '', kind: '', wish: '', fast: null };
  /** La fête écrite est-elle si proche qu'une livraison arriverait trop tard ? */
  const isLate = (occasion) => ctx.p.events.some((e) => e.in <= LATE && (e.kind === 'noel' ? /^no[eë]l/i : /^anniv/i).test(occasion.trim()));
  const choice = (name, rows, value) =>
    `<div class="seg" role="radiogroup" aria-label="${name === 'budget' ? 'Budget' : 'Genre de cadeau'}">${rows.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;

  root.innerHTML = `
    <section class="ideas-section" aria-labelledby="kept-heading">
      <h2 class="h2" id="kept-heading">Idées gardées</h2>
      <div data-saved></div>
      <form class="idea-entry" data-own>
        <label class="field"><span>Ajouter une idée</span><input name="title" maxlength="2000" autocomplete="off" required placeholder="Un cours de poterie, ou colle un lien"></label>
        <div class="idea-options">
          ${wishFields()}
          ${others.length ? `<details class="who-more"><summary>Choisir qui la voit</summary>${viewerFields(others, null)}</details>` : ''}
        </div>
        <button type="submit" class="btn">${icon('plus')}Garder cette idée</button>
      </form>
    </section>
    <section class="ideas-section" aria-labelledby="requested-heading">
      <h2 class="h2" id="requested-heading">Cadeaux demandés</h2>
      <div data-asked></div>
      <button type="button" class="link" data-write-wish>${icon('plus')}Noter un cadeau demandé</button>
      <form class="idea-entry" data-wish hidden>
        <label class="field"><span>Qu’est-ce que ${esc(ctx.p.name)} aimerait recevoir ?</span><input name="title" maxlength="2000" autocomplete="off" required placeholder="Une idée vague, un titre exact ou un lien"></label>
        <div class="idea-options">${wishFields()}</div>
        <button type="submit" class="btn">Ajouter</button>
      </form>
      <p class="jot-out" role="status" data-learned></p>
    </section>
    <section class="ideas-section" aria-labelledby="suggested-heading">
      <h2 class="h2" id="suggested-heading">Idées suggérées</h2>
      <form class="ask-form" data-ask>
        <div class="ask-row">
          <label class="field"><span>Pour quelle occasion ?</span><input name="occasion" list="occasions" maxlength="60" value="${esc(last.occasion)}" autocomplete="off"><datalist id="occasions"><option value="Noël"><option value="Anniversaire"><option value="Remerciement"><option value="Crémaillère"><option value="Sans raison"></datalist></label>
          <label class="field field-wide"><span>Une précision ? (facultatif)</span><input name="wish" maxlength="300" value="${esc(last.wish)}" placeholder="Quelque chose à faire ensemble, pas trop encombrant…" autocomplete="off"></label>
        </div>
        <div class="ask-row">
          <div class="field"><span>Budget en ${esc(state.me.user.currency)}</span>${choice('budget', BUDGETS, last.budget)}</div>
          <div class="field"><span>Genre de cadeau</span>${choice('kind', KINDS, last.kind)}</div>
        </div>
        <label class="tick"><input type="checkbox" name="fast" ${last.fast ?? isLate(last.occasion) ? 'checked' : ''}><span>Sans livraison<small>À trouver en magasin, à imprimer ou à faire soi-même.</small></span></label>
        <button class="btn btn-main btn-big">${icon('gift')}<span>Trouver des idées</span></button>
      </form>
      <div data-out aria-live="polite"></div>
    </section>
    <section class="ideas-section" aria-labelledby="given-heading" data-given hidden>
      <h2 class="h2" id="given-heading">Cadeaux déjà offerts</h2>
      <div data-history></div>
    </section>`;
  const out = $('[data-out]', root);
  const saved = $('[data-saved]', root);
  const askedBox = $('[data-asked]', root);
  const given = $('[data-given]', root);
  const own = $('[data-own]', root);
  const requested = $('[data-wish]', root);
  const ownForm = bindWish(own, 'title');
  const wishForm = bindWish(requested, 'title');
  let searching = false;
  let refusing = null; // idée en train d'être écartée : on demande pourquoi

  const links = (i) => `<a class="link" href="https://www.google.com/search?q=${encodeURIComponent(i.search || i.title)}" target="_blank" rel="noopener noreferrer">Chercher en ligne${icon('external')}</a>`;
  const facts = (i) => [money(i.priceMin, i.priceMax, i.currency), KIND_NAME[i.kind]].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');
  const basis = (i) => (i.basedOn.length ? `<p class="idea-from">D’après : ${esc(i.basedOn.join(', '))}.</p>` : '');

  const proposal = (i, n) => `<li class="idea" data-id="${i.id}" style="--n:${n}">
      ${fresh ? `<span class="wrap wrap-l">${paper(ctx.p)}</span><span class="wrap wrap-r">${paper(ctx.p)}</span>${bow(ctx.p)}` : ''}
      <div class="idea-main"><h3 class="idea-title">${esc(i.title)}</h3>
        ${i.why ? `<p class="idea-why">${esc(i.why)}</p>` : ''}${basis(i)}
        ${i.quick ? `<p class="idea-quick">${esc(i.quick)}</p>` : ''}
        <p class="idea-facts">${facts(i)}${links(i)}</p>
      </div>
      ${
        refusing === i.id
          ? `<div class="idea-do" role="group" aria-label="Pourquoi écarter cette idée ?"><span>Pourquoi ?</span>${Object.entries(REASONS).map(([k, l]) => `<button type="button" class="btn btn-sm" data-to="dismissed" data-reason="${k}">${l}</button>`).join('')}<button type="button" class="link" data-to="dismissed">Sans raison</button></div>`
          : `<div class="idea-do" role="group" aria-label="Actions sur la suggestion">
        <button type="button" class="btn btn-main btn-sm" data-to="kept">Garder</button>
        <button type="button" class="btn btn-sm" data-to="owned">L’a déjà</button>
        <button type="button" class="btn btn-sm" data-refuse>Écarter</button>
      </div>`
      }
      ${refusing === i.id ? '' : `<p class="tweaks"><span>Plutôt</span>${Object.entries(TWEAKS).filter(([k]) => k !== 'price' || i.priceMax).map(([k, l]) => `<button type="button" class="link" data-tweak="${k}">${l}</button>`).join('')}</p>`}
    </li>`;

  /** Fête, étape et prix d'un cadeau dont on s'occupe. */
  const plan = (i) => {
    const events = [...new Set([i.event, ...ctx.p.events.map((e) => e.event), ...ctx.p.recent.map((e) => e.event), 'autre'])].filter(Boolean);
    return `<div class="plan">
      <label>Pour <select data-set="event">${options(events.map((e) => [e, eventLabel(e)]), i.event)}</select></label>
      <label>Étape <select data-set="progress">${options(Object.entries(STAGES), i.progress)}</select></label>
      ${i.shared ? '' : `<label>Payé en ${esc(state.me.user.currency)} <input data-set="paid" inputmode="decimal" maxlength="12" autocomplete="off" value="${i.paid ?? ''}"></label>`}</div>`;
  };
  /** Cadeau commun : ce qui est réuni, la part de chacun (avec statut remboursé), et la sienne. */
  const pot = (i) => {
    const sum = i.shares.reduce((n, s) => n + s.amount, 0);
    const mine = i.shares.find((s) => s.me);
    const shareList = i.shares
      .map((s) => {
        const canToggle = i.mine || s.me;
        const paidLabel = s.paid ? 'remboursé' : 'à rembourser';
        const toggle = canToggle
          ? `<button type="button" class="link share-paid-btn ${s.paid ? 'is-paid' : ''}" data-share-paid="${esc(s.userId)}" data-paid-val="${s.paid ? '0' : '1'}" title="Cliquer pour changer le statut">${s.paid ? '✓ remboursé' : 'à rembourser'}</button>`
          : `<small>${paidLabel}</small>`;
        return `<span class="share-chip">${s.me ? 'Toi' : esc(s.name)} ${esc(amount(s.amount, i.currency))} (${toggle})</span>`;
      })
      .join(' ');
    return `<div class="pot"><p><b>Cadeau commun</b> ${sum ? `${esc(amount(sum, i.currency))} réunis${i.priceMax ? ` sur ${esc(amount(i.priceMax, i.currency))}` : ''}.` : 'Personne n’a encore indiqué sa part.'}</p>${shareList ? `<div class="share-list">${shareList}</div>` : ''}
      <form class="pot-form" data-share><label for="s-${i.id}">Ta part en ${esc(i.currency)}</label><input id="s-${i.id}" name="amount" inputmode="decimal" maxlength="12" autocomplete="off" value="${mine ? mine.amount : ''}"><button class="btn btn-sm">${mine ? 'Changer' : 'Participer'}</button>${i.mine ? '<button type="button" class="link" data-unshare>Ne plus partager</button>' : ''}</form></div>`;
  };

  const keeper = (i) => {
    const other = i.holder && !i.mine;
    const actions =
      i.status === 'given'
        ? i.mine || !i.holder ? `<button type="button" class="link" data-to="${i.mine ? 'reserved' : 'kept'}">Pas encore offert</button>` : ''
        : other
          ? ''
          : i.status === 'reserved'
            ? '<button type="button" class="btn btn-sm btn-main" data-to="given">C’est offert</button><button type="button" class="btn btn-sm" data-card>Le mot</button>' + (!i.shared && ctx.circle.length > 1 ? '<button type="button" class="btn btn-sm" data-shared>Offrir à plusieurs</button>' : '') + '<button type="button" class="btn btn-sm" data-to="kept">Finalement non</button>'
            : `<button type="button" class="btn btn-sm btn-main" data-to="reserved">Je m’en occupe</button>${i.wished ? '<button type="button" class="btn btn-sm" data-to="owned">L’a déjà</button>' : ''}${i.wished === 'self' ? '' : `<button type="button" class="icon-btn" data-to="dismissed" aria-label="Retirer ${esc(i.title)}">${icon('trash')}</button>`}`;
    const editBtn = i.status === 'given' || i.wished === 'self' ? '' : '<button type="button" class="btn btn-sm" data-edit-idea>Modifier</button>';
    const criteria = i.status === 'given' ? '' : '<button type="button" class="btn btn-sm" data-criteria>Critères</button>';
    const commentsBtn = i.status === 'given' ? '' : `<button type="button" class="btn btn-sm" data-comments>Notes${i.commentCount ? ` (${i.commentCount})` : ''}</button>`;
    const photoBtn = i.status === 'given' ? '' : '<button type="button" class="btn btn-sm" data-idea-photo>Ajouter une photo</button>';
    const viewersBtn = i.canHide && others.length && i.status !== 'given' ? '<button type="button" class="btn btn-sm" data-viewers>Qui la voit ?</button>' : '';
    const secret = i.secret ? `<b class="badge-taken">${i.secret.names.length ? `Secrète, partagée avec ${esc(listWords(i.secret.names))}` : 'Secrète, visible par toi uniquement'}</b>` : '';
    const who = i.status === 'reserved' ? (i.mine ? 'Tu t’en occupes' : `${i.holder} s’en occupe`) : i.status === 'given' ? `Offert par ${i.mine ? 'toi' : i.holder || 'un proche'}, ${agoDate(i.date)}` : '';
    const pubBadge = i.publicClaim && i.status === 'kept' ? `<b class="badge-taken">Pris via la liste publique${i.publicClaim.name ? ` (${esc(i.publicClaim.name)})` : ''}</b>` : '';
    const prioBadge = i.priority ? `<b class="badge-prio">${icon('heart')}Coup de cœur</b> ` : '';
    const requestedBy = i.wished === 'self' ? `<span>Demandé par ${esc(ctx.p.name)} en personne</span>` : '';
    return `<li class="kept kept-${i.status} ${i.priority ? 'wish-prio-item' : ''}" data-id="${i.id}">
      ${wishPicture(id, i)}
      <div class="kept-main">
        <h3>${prioBadge}${esc(i.title)}</h3>
        <p class="idea-facts">${who ? `<b>${esc(who)}</b>` : ''}${pubBadge}${secret}${i.status === 'given' ? '' : requestedBy + facts(i)}</p>
        ${i.status === 'given' ? '' : `<p class="idea-facts">${wishLink(i)}${links(i)}</p>`}
        ${i.details && i.status !== 'given' ? `<p class="wish-details">${esc(i.details)}</p>` : ''}
        ${photoStrip(id, i.photos, { removable: i.status !== 'given' })}
        ${i.status === 'given' ? '' : criteriaList(i.criteriaSelf, `Critères écrits par ${ctx.p.name}`) + criteriaList(i.criteria)}
        ${i.withdrawn && i.status !== 'given' ? `<p class="idea-from">${esc(ctx.p.name)} a retiré cette demande de sa liste.</p>` : ''}
        ${i.quick && i.status !== 'given' ? `<p class="idea-quick">${esc(i.quick)}</p>` : ''}
        ${i.status === 'reserved' && i.mine ? plan(i) : ''}
        ${i.status === 'reserved' && i.shared ? pot(i) : ''}
        ${i.status === 'given' && i.mine ? `<div class="liked"><span>Ça lui a plu ?</span>${feedbackButtons(i.feedback)}</div>` : ''}
        ${actions ? `<div class="idea-do" role="group" aria-label="Suivi du cadeau">${actions}</div>` : ''}
        ${i.status === 'given' ? '' : `<div class="idea-do idea-tools" role="group" aria-label="Options de l’idée">${editBtn}${criteria}${commentsBtn}${photoBtn}${viewersBtn}</div>`}
      </div>
    </li>`;
  };

  function paint() {
    if (!searching) {
      const news = ideas.filter((i) => i.status === 'new');
      out.innerHTML = `${notice ? `<p class="notice">${notice}</p>` : ''}${news.length ? `<ul class="ideas ${fresh ? 'ideas-in' : ''}">${news.map(proposal).join('')}</ul><p class="after">Les prix sont des estimations. Rien ne te convient ? Change la précision ou le budget et relance : les idées déjà vues ne reviennent pas.</p>` : ''}`;
    }
    const mine = (s) => ideas.filter((i) => i.status === s && (s === 'given' || !i.wished));
    const list = (rows) => rows.length ? `<ul class="keeps">${rows.map(keeper).join('')}</ul>` : '';
    saved.innerHTML = list([...mine('reserved'), ...mine('kept')]) || '<p class="hint-text">Tu n’as pas encore d’idée gardée.</p>';
    const history = mine('given');
    given.hidden = !history.length;
    $('[data-history]', given).innerHTML = list(history);
    const wishes = ideas.filter((i) => i.wished && (i.status === 'kept' || i.status === 'reserved')).sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0) || (a.status === 'reserved') - (b.status === 'reserved') || (a.wished === 'others') - (b.wished === 'others'));
    askedBox.innerHTML = list(wishes);
  }
  paint();

  // « Sans livraison » suit la fête choisie, tant qu'on n'y a pas touché.
  const ask = $('[data-ask]', root).elements;
  let touched = last.fast !== null;
  ask.fast.addEventListener('change', () => (touched = true));
  ask.occasion.addEventListener('input', () => !touched && (ask.fast.checked = isLate(ask.occasion.value)));

  $('[data-ask]', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const [, , min, max] = BUDGETS.find(([v]) => v === f.budget.value);
    asked.set(id, { occasion: f.occasion.value, budget: f.budget.value, kind: f.kind.value, wish: f.wish.value, fast: f.fast.checked });
    refusing = null;
    const btn = $('.btn-main', f);
    busy(btn, async () => {
      searching = true;
      out.innerHTML = `<div class="wait"><span class="wait-paper">${paper(ctx.p)}</span><p>${state.me.ai.available ? 'L’IA relit les goûts, le carnet et ce qui a déjà été offert. Compte une vingtaine de secondes.' : 'Recherche dans le catalogue…'}</p></div>`;
      let r;
      try {
        r = await api.post(`/people/${id}/ideas`, { occasion: f.occasion.value, wish: f.wish.value, kind: f.kind.value || null, min, max, fast: f.fast.checked });
      } catch (err) {
        searching = false;
        paint();
        throw err;
      }
      searching = false;
      ideas = r.ideas;
      notice = r.found ? NOTICES[r.notice] || '' : ctx.p.likes ? 'Plus rien de neuf avec ces critères. Élargis le budget, ou précise d’autres goûts.' : `Il manque des goûts pour choisir. <a class="link" href="#/p/${id}/sort">Trie quelques cartes</a>, puis reviens ici.`;
      if (['none', 'own_key', 'error'].includes(r.notice) && state.me.instance.userKeys && r.found) notice += ' <a class="link" href="#/account">Régler mon moteur IA</a>';
      fresh = r.found > 0;
      paint();
      fresh = false;
      if (r.found) out.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      const me = await api.get('/auth/me').catch(() => null);
      if (me) state.me = me;
    });
  });

  const DONE = { kept: 'Idée gardée.', owned: 'Noté : ne sera plus proposé.', dismissed: 'Idée écartée.', reserved: 'C’est noté, les autres voient que tu t’en occupes.', given: 'Offert. Ce cadeau ne sera plus proposé.' };
  const patch = (idea, body) => api.patch(`/people/${id}/ideas/${idea}`, body);
  const move = async (idea, status, btn, extra = {}) => {
    const old = ideas.find((i) => i.id === idea);
    const before = old?.status || 'new';
    if (before === 'reserved' && status === 'kept' && old.shares.some((s) => !s.me) && !(await confirmBox('D’autres proches participent à ce cadeau. Leurs parts seront effacées.', 'Y renoncer'))) return;
    // Annuler rend aussi la fête, l'étape, le prix et le mot.
    const back = before === 'reserved' ? { event: old.event, progress: old.progress, paid: old.paid, card: old.card, shared: old.shared } : before === 'given' && old.feedback ? { event: old.event, feedback: old.feedback } : {};
    await busy(btn, async () => {
      const r = await patch(idea, { status, ...extra });
      refusing = null;
      ideas = r.ideas;
      ctx.update(r.person);
      paint();
      toast(DONE[status] || 'C’est annulé.', status === 'new' ? {} : { action: 'Annuler', onAction: () => move(idea, before, null, back) });
    });
  };
  root.addEventListener('click', (e) => {
    const writeWish = e.target.closest('[data-write-wish]');
    if (writeWish) {
      writeWish.hidden = true;
      requested.hidden = false;
      return requested.elements.title.focus();
    }
    const phOpen = e.target.closest('[data-photo-open]');
    if (phOpen) return openPhoto(id, phOpen.dataset.photoOpen);
    const phDel = e.target.closest('[data-photo-del]');
    if (phDel) {
      const ideaId = phDel.closest('[data-id]').dataset.id;
      return busy(phDel, async () => {
        await api.del(`/people/${id}/photos/${phDel.dataset.photoDel}`);
        const gift = ideas.find((x) => x.id === ideaId);
        if (gift) gift.photos = (gift.photos || []).filter((p) => p.id !== phDel.dataset.photoDel);
        paint();
        toast('Photo supprimée.');
      });
    }
    const b = e.target.closest('button');
    const gift = ideas.find((i) => i.id === b?.closest('[data-id]')?.dataset.id);
    if (b?.hasAttribute('data-share-paid') && gift) {
      return busy(b, async () => {
        const r = await api.patch(`/people/${id}/ideas/${gift.id}/share/${b.dataset.sharePaid}`, { paid: b.dataset.paidVal === '1' });
        ideas = r.ideas;
        paint();
        toast('Statut de remboursement mis à jour.');
      });
    }
    if (b?.hasAttribute('data-idea-photo') && gift) {
      return pickPhoto(async (file) => {
        toast('Envoi de la photo…');
        const photo = await uploadPhoto(id, 'idea', gift.id, file);
        gift.photos = [...(gift.photos || []), photo];
        paint();
        toast('Photo ajoutée.');
      });
    }
    if (b?.hasAttribute('data-edit-idea') && gift) {
      const d = dialog(`<h2 class="h2">Modifier l’idée</h2><form><label class="field"><span>Nom du cadeau</span><input name="title" maxlength="2000" required autocomplete="off"></label>${wishFields()}<button class="btn btn-main">Enregistrer</button></form>`, 'Modifier l’idée');
      const f = $('form', d);
      const wf = bindWish(f, 'title');
      wf.fill({ title: gift.title, url: gift.url || '', price: gift.priceMax ?? null, currency: gift.currency, criteria: gift.criteria || [] });
      f.elements.title.focus();
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        busy($('button', f), async () => {
          const r = await api.put(`/people/${id}/ideas/${gift.id}/edit`, wf.body());
          ideas = r.ideas;
          d.close();
          paint();
          toast('Idée modifiée.');
        });
      });
      return;
    }
    if (b?.hasAttribute('data-comments') && gift) {
      openComments(id, gift, (count) => {
        gift.commentCount = count;
        paint();
      });
      return;
    }
    if (b?.hasAttribute('data-viewers') && gift) {
      const d = dialog(`<h2 class="h2">Garder le secret</h2><form><p>${esc(gift.title)}</p>${viewerFields(others, gift.secret)}<p class="hint-text">Qui s’en occupe ou participe au cadeau la voit toujours. ${esc(ctx.p.name)} ne la voit jamais.</p><button class="btn btn-main">Enregistrer</button></form>`, 'Qui voit cette idée');
      const f = $('form', d);
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        busy($('.btn-main', f), async () => {
          const r = await api.put(`/people/${id}/ideas/${gift.id}/viewers`, { viewers: readViewers(f) });
          ideas = r.ideas;
          ctx.update(r.person);
          d.close();
          paint();
          toast('Enregistré.');
        });
      });
      return;
    }
    const c = e.target.closest('[data-criteria]');
    if (c) {
      return editCriteria(id, ideas.find((i) => i.id === c.closest('[data-id]').dataset.id), `Visibles des proches qui complètent ce profil, jamais de ${ctx.p.name}.`, (r) => {
        ideas = r.ideas;
        paint();
      });
    }
    if (!gift) return undefined;
    const apply = (r, message) => {
      ideas = r.ideas;
      ctx.update(r.person);
      paint();
      if (message) toast(message);
    };
    if (b.dataset.to) move(gift.id, b.dataset.to, b, b.dataset.reason ? { reason: b.dataset.reason } : {});
    else if ('refuse' in b.dataset) {
      refusing = gift.id;
      paint();
      $(`[data-id="${gift.id}"] [data-reason]`, out)?.focus();
    } else if (b.dataset.tweak) swap(gift, b);
    else if ('card' in b.dataset) openCard(ctx.p, gift, (r) => apply(r));
    else if ('shared' in b.dataset) busy(b, async () => apply(await patch(gift.id, { shared: true }), 'Les autres proches peuvent maintenant indiquer leur part.'));
    else if ('unshare' in b.dataset)
      (async () => {
        if (gift.shares.some((s) => !s.me) && !(await confirmBox('Les parts déjà indiquées seront effacées.', 'Ne plus partager'))) return;
        busy(b, async () => apply(await patch(gift.id, { shared: false })));
      })();
    else if (b.dataset.feedback)
      busy(b, async () => {
        const same = gift.feedback === b.dataset.feedback;
        apply(await patch(gift.id, { feedback: same ? null : b.dataset.feedback }), same ? 'Réponse retirée.' : 'C’est noté : les prochaines idées en tiendront compte.');
        $(`[data-id="${gift.id}"] [data-feedback="${b.dataset.feedback}"]`, given)?.focus();
      });
    return undefined;
  });
  /** « Plutôt comme ça » : la nouvelle idée prend la place de l'ancienne, les autres ne bougent pas. */
  function swap(gift, b) {
    const li = b.closest('[data-id]');
    li.classList.add('is-busy');
    return busy(b, async () => {
      try {
        const r = await api.post(`/people/${id}/ideas/${gift.id}/swap`, { tweak: b.dataset.tweak });
        const fresher = r.ideas.find((i) => i.id === r.swapped);
        const place = new Map(ideas.map((i, n) => [i.id, n]));
        place.set(r.swapped, place.get(gift.id));
        ideas = r.ideas.sort((x, y) => (place.get(x.id) ?? -1) - (place.get(y.id) ?? -1));
        ctx.update(r.person);
        paint();
        toast(`À la place : ${fresher.title}.`);
        $(`[data-id="${r.swapped}"] button`, out)?.focus({ preventScroll: true });
      } finally {
        li.classList.remove('is-busy');
      }
    });
  }
  root.addEventListener('change', (e) => {
    const el = e.target.closest('[data-set]');
    if (!el) return;
    const gift = ideas.find((i) => i.id === el.closest('[data-id]').dataset.id);
    const key = el.dataset.set;
    patch(gift.id, { [key]: el.value }).then(
      (r) => {
        // Pas de nouveau dessin : on est peut-être déjà dans le champ suivant.
        ideas = r.ideas;
        ctx.update(r.person);
        toast('Enregistré.', { ms: 1800 });
      },
      (err) => {
        el.value = gift[key] ?? '';
        toast(err.message, { kind: 'error', ms: 7000 });
      }
    );
  });
  root.addEventListener('submit', (e) => {
    const share = e.target.closest('[data-share]');
    if (share) {
      e.preventDefault();
      const gift = share.closest('[data-id]').dataset.id;
      busy($('button', share), async () => {
        const r = await api.put(`/people/${id}/ideas/${gift}/share`, { amount: share.elements.amount.value });
        ideas = r.ideas;
        paint();
        toast(share.elements.amount.value.trim() ? 'Ta part est notée.' : 'Tu ne participes plus.');
      });
      return;
    }
    const f = e.target.closest('[data-own], [data-wish]');
    if (!f) return;
    const wish = f === requested;
    const fields = wish ? wishForm : ownForm;
    e.preventDefault();
    busy($('button[type="submit"]', f), async () => {
      const viewers = wish ? null : readViewers(f);
      const r = await api.post(`/people/${id}/${wish ? 'wishes' : 'ideas/own'}`, { ...fields.body(), ...(viewers && { viewers }) });
      ideas = r.ideas;
      ctx.update(r.person);
      f.reset();
      fields.reset();
      const visibility = $('.who-more', f);
      if (visibility) visibility.open = false;
      paint();
      f.elements.title.focus();
      if (wish) tellLearned($('[data-learned]', root), id, 'Ajouté aux cadeaux demandés.', r, ctx.update);
      else toast(DONE.kept);
    });
  });
}

async function openComments(personId, gift, onCount) {
  let { comments } = await api.get(`/people/${personId}/ideas/${gift.id}/comments`);
  const d = dialog(
    `<div class="comments-dlg"><h2 class="h2">Discussion entre proches</h2><p class="hint-text"><b>${esc(gift.title)}</b> — ces notes ne sont jamais montrées à la personne concernée.</p><div data-thread></div><form class="comment-form"><label class="sr" for="cmt-text">Ajouter un message</label><textarea id="cmt-text" name="text" rows="2" maxlength="800" required placeholder="Qui passe l’acheter ? Une promo ? Une idée pour aller avec…"></textarea><button class="btn btn-main btn-sm">Envoyer</button></form></div>`,
    'Discussion entre proches'
  );
  const thread = $('[data-thread]', d);
  const paintThread = () => {
    thread.innerHTML = comments.length
      ? `<ul class="comment-list">${comments.map((c) => `<li data-cmt="${esc(c.id)}"><div><b>${esc(c.author)}</b><p>${esc(c.text)}</p></div>${c.mine ? `<button type="button" class="icon-btn" data-cmt-del aria-label="Supprimer">${icon('x')}</button>` : ''}</li>`).join('')}</ul>`
      : '<p class="hint-text">Aucun message pour l’instant.</p>';
    onCount(comments.length);
  };
  paintThread();
  thread.addEventListener('click', (e) => {
    const del = e.target.closest('[data-cmt-del]');
    if (!del) return;
    const cid = del.closest('[data-cmt]').dataset.cmt;
    busy(del, async () => {
      ({ comments } = await api.del(`/people/${personId}/ideas/${gift.id}/comments/${cid}`));
      paintThread();
    });
  });
  $('form', d).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      ({ comments } = await api.post(`/people/${personId}/ideas/${gift.id}/comments`, { text: f.text.value }));
      f.text.value = '';
      paintThread();
      f.text.focus();
    });
  });
}
