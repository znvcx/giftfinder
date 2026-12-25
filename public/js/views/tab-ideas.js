// « Cadeaux » : une liste courte. Toucher un cadeau ouvre son détail. La recherche d'idées a sa propre page (#/p/ID/find).
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, icon, $, $$, amount, money, toast, busy, agoDate, confirmBox, dialog, fold, keepFolds, line, listWords, menuItem, plural, sheet } from '../ui.js';
import { tellLearned } from '../notes.js';
import { wishFields, bindWish, wishPicture, wishLink, criteriaList, editCriteria } from '../wish.js';
import { paper, bow } from '../paper.js';
import { FEEDBACK, STAGES, eventLabel, feedbackButtons, kindOf, nextStep, openCard, openFollow, track } from '../gifts.js';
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
const TWEAKS = { price: 'Moins cher', plain: 'Plus original', together: 'À faire ensemble' };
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
const viewerFields = (others, secret) => `<fieldset class="field who-sees"><legend>Qui voit cette idée ?</legend>
  <label class="tick"><input type="radio" name="sees" value="all" ${secret ? '' : 'checked'}><span>Tous les proches<small>Y compris ceux qui rejoindront ce profil plus tard.</small></span></label>
  <label class="tick"><input type="radio" name="sees" value="some" ${secret ? 'checked' : ''}><span>Seulement ceux que je coche<small>Aucune case cochée : toi uniquement.</small></span></label>
  <div class="who-list">${others.map((m) => `<label class="tick"><input type="checkbox" name="viewer" value="${esc(m.id)}" ${!secret || secret.viewers.includes(m.id) ? 'checked' : ''}><span>${esc(m.name)}</span></label>`).join('')}</div></fieldset>`;
/** null : tout le monde. */
const readViewers = (form) => (form.elements.sees?.value === 'some' ? $$('input[name="viewer"]:checked', form).map((x) => x.value) : null);

// La dernière demande, gardée par personne le temps de la visite.
const asked = new Map();

export async function mount(root, ctx, wanted) {
  const finding = wanted === 'find';
  const { id } = ctx;
  let { ideas } = await api.get(`/people/${id}/ideas`);
  // Le nom des fêtes ajoutées à la main, si un cadeau en dépend.
  const customEvents = ideas.some((i) => i.event?.startsWith('custom:')) ? (await api.get('/board')).customEvents : [];
  const partyName = (e) => customEvents.find((c) => c.key === e)?.title || (e === 'autre' ? 'une autre occasion' : eventLabel(e));
  let notice = '';
  const others = ctx.circle.filter((m) => !m.me);
  let fresh = false;
  const last = asked.get(id) || { occasion: kindOf(ctx.p.events[0].event) === 'noel' ? 'Noël' : 'Anniversaire', budget: '', kind: '', wish: '', fast: null };
  /** La fête écrite est-elle si proche qu'une livraison arriverait trop tard ? */
  const isLate = (occasion) => ctx.p.events.some((e) => e.in <= LATE && (e.kind === 'noel' ? /^no[eë]l/i : /^anniv/i).test(occasion.trim()));
  const n = esc(ctx.p.name);
  const open = new Set();
  root.innerHTML = finding
    ? `<a class="back" href="#/p/${id}/ideas">${icon('back')}Cadeaux</a>
    <section class="block" aria-labelledby="g-find">
      <h2 class="h2" id="g-find">Trouver une idée</h2>
      <form class="ask-form" data-ask>
        <div class="ask-row">
          <label class="field"><span>Pour quelle occasion ?</span><input name="occasion" list="occasions" maxlength="60" value="${esc(last.occasion)}" autocomplete="off"><datalist id="occasions"><option value="Noël"><option value="Anniversaire"><option value="Remerciement"><option value="Crémaillère"><option value="Sans raison"></datalist></label>
          <label class="field"><span>Budget en ${esc(state.me.user.currency)}</span><select name="budget">${BUDGETS.map(([v, l]) => `<option value="${v}" ${v === last.budget ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <button class="btn btn-main">${icon('gift')}<span>Proposer des idées</span></button>
        </div>
        <details class="ask-more" ${last.wish || last.kind ? 'open' : ''}><summary>Plus de critères</summary><div>
          <label class="field"><span>Ce que tu as en tête</span><input name="wish" maxlength="300" value="${esc(last.wish)}" placeholder="Quelque chose à faire ensemble" autocomplete="off"></label>
          <div class="field"><span>Genre de cadeau</span><div class="seg" role="radiogroup" aria-label="Genre de cadeau">${KINDS.map(([v, l]) => `<label><input type="radio" name="kind" value="${v}" ${v === last.kind ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
          <label class="tick"><input type="checkbox" name="fast" ${last.fast ?? isLate(last.occasion) ? 'checked' : ''}><span>Sans livraison<small>En magasin, à imprimer ou fait maison.</small></span></label>
        </div></details>
        <p class="hint-text" data-fast-say hidden>La fête est proche : seulement des idées sans livraison.</p>
      </form>
      <div data-out aria-live="polite"></div>
    </section>
    <section class="block find-wishes" aria-labelledby="g-asked" data-asked hidden></section>`
    : `<p class="jot-out" role="status" data-learned></p>
    <div data-blank></div>
    <section class="block" aria-labelledby="g-plan" data-planned></section>
    <section class="block" aria-labelledby="g-wished" data-wished></section>
    <section class="block" aria-labelledby="g-kept" data-kept></section>
    <div class="row row-tight gift-top" data-top><a class="btn btn-main" href="#/p/${id}/find">${icon('gift')}Trouver une idée</a><button type="button" class="btn" data-add-wish>${icon('heart')}Noter une demande</button><button type="button" class="btn" data-add-idea>${icon('plus')}Ajouter une idée</button></div>
    <section class="folds" data-given></section>`;
  const out = $('[data-out]', root);
  if (!finding) keepFolds($('[data-given]', root), open);
  let searching = false;
  let asking = null; // idée qu'on écarte : on demande pourquoi
  let shown = null; // panneau ouvert : { id, box, draw, close }

  const links = (i) => `<a class="link" href="https://www.google.com/search?q=${encodeURIComponent(i.search || i.title)}" target="_blank" rel="noopener noreferrer">Chercher en ligne${icon('external')}</a>`;
  const facts = (i) => [money(i.priceMin, i.priceMax, i.currency), KIND_NAME[i.kind]].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');
  const basis = (i) => (i.basedOn.length ? `<p class="idea-from">D’après : ${esc(i.basedOn.join(', '))}.</p>` : '');

  /** Une suggestion : son nom, son prix. Le reste s'ouvre. */
  const proposal = (i, n) => `<li class="idea" data-id="${i.id}" style="--n:${n}">
      ${fresh ? `<span class="wrap wrap-l">${paper(ctx.p)}</span><span class="wrap wrap-r">${paper(ctx.p)}</span>${bow(ctx.p)}` : ''}
      <button type="button" class="idea-open" data-open><b class="idea-title">${esc(i.title)}</b><small>${esc([money(i.priceMin, i.priceMax, i.currency), KIND_NAME[i.kind]].filter(Boolean).join(', '))}</small></button>
      <button type="button" class="btn btn-sm btn-keep" data-to="kept" aria-label="Garder ${esc(i.title)}">Garder</button>
    </li>`;
  const act = (attr, name, label, danger) => menuItem(attr, name, label, danger);
  const acts = (items) => {
    const list = items.filter(Boolean);
    return list.length ? `<div class="acts">${list.join('')}</div>` : '';
  };
  const proposalSheet = (i) =>
    asking === i.id
      ? `<h2 class="h2">Pourquoi l’écarter ?</h2><p>${esc(i.title)}</p>
        ${acts([act('data-to="owned"', 'check', `${ctx.p.name} l’a déjà`), ...Object.entries(REASONS).map(([k, l]) => act(`data-to="dismissed" data-reason="${k}"`, 'x', l)), act('data-to="dismissed"', 'x', 'Autre raison')])}
        <button type="button" class="link" data-back>Revenir à l’idée</button>`
      : `<h2 class="h2">${esc(i.title)}</h2>
        ${i.why ? `<p>${esc(i.why)}</p>` : basis(i)}
        ${i.quick ? `<p class="idea-quick">${esc(i.quick)}</p>` : ''}
        <p class="idea-facts">${facts(i)}${links(i)}</p>
        <button type="button" class="btn btn-main" data-to="kept">Garder cette idée</button>
        <h3>Remplacer par une idée</h3>
        <div class="row row-tight">${Object.entries(TWEAKS).filter(([k]) => k !== 'price' || i.priceMax).map(([k, l]) => `<button type="button" class="btn btn-sm" data-tweak="${k}">${l}</button>`).join('')}</div>
        ${acts([act('data-refuse', 'trash', 'Écarter cette idée', true)])}`;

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

  /** Dans la liste : le nom, une précision, où il en est. */
  const row = (i) => {
    const mine = i.status === 'reserved' && i.mine;
    const done = i.status === 'given';
    const wishFrom = i.wished === 'self' ? `Demandé par ${ctx.p.name}` : i.wished === 'others' ? 'Entendu par un proche' : '';
    const note = done
      ? agoDate(i.date)
      : i.status === 'reserved'
        ? [i.event && partyName(i.event), wishFrom].filter(Boolean).join(' · ')
        : i.publicClaim
          ? 'Pris via la liste publique'
          : [wishFrom, money(i.priceMin, i.priceMax, i.currency)].filter(Boolean).join(' · ');
    const at = done ? (i.mine && !i.feedback ? 'Ça lui a plu ?' : i.feedback ? FEEDBACK[i.feedback] : '') : mine ? STAGES[i.progress] : i.holder ? `${i.holder} s’en occupe` : '';
    return `<li data-id="${i.id}">${line({ attr: 'data-open', pic: wishPicture(id, i), title: `${i.priority && !done ? `${icon('heart')}<span class="sr">Coup de cœur : </span>` : ''}${esc(i.title)}${i.secret ? `${icon('lock')}<span class="sr">, idée secrète</span>` : ''}`, note: esc(note || ''), state: esc(at), on: mine })}</li>`;
  };

  /** Le détail : où il en est, ce qu'il faut savoir, puis tout ce qu'on peut faire. */
  const keeper = (i) => {
    const mine = i.status === 'reserved' && i.mine;
    const other = i.holder && !i.mine;
    const done = i.status === 'given';
    const step = mine ? nextStep(i) : null;
    const main = step
      ? `<button type="button" class="btn btn-main" data-step>${step.label}</button>`
      : i.status === 'kept'
        ? '<button type="button" class="btn btn-main" data-to="reserved">Je m’en occupe</button>'
        : '';
    const items = done
      ? [!other && menuItem(`data-to="${i.mine ? 'reserved' : 'kept'}"`, 'undo', 'Pas encore offert')]
      : [
          mine && menuItem('data-follow="stage"', 'calendar', 'Fête, étape et prix'),
          mine && menuItem('data-card', 'gift', 'Écrire le mot'),
          mine && !i.shared && ctx.circle.length > 1 && menuItem('data-shared', 'users', 'Offrir à plusieurs'),
          i.wished === 'self' ? menuItem('data-criteria', 'pencil', 'Ajouter des critères') : menuItem('data-edit-idea', 'pencil', 'Modifier'),
          (others.length || i.commentCount) && menuItem('data-comments', 'chat', i.commentCount ? `Discussion (${i.commentCount})` : 'Discuter entre proches'),
          menuItem('data-idea-photo', 'camera', 'Ajouter une photo'),
          i.canHide && others.length && menuItem('data-viewers', 'lock', 'Choisir qui la voit'),
          i.status === 'kept' && menuItem('data-to="owned"', 'check', `${ctx.p.name} l’a déjà`),
          mine && menuItem('data-to="kept"', 'undo', 'Je ne m’en occupe plus'),
          i.status === 'kept' && i.wished !== 'self' && menuItem('data-to="dismissed"', 'trash', 'Retirer', true),
        ];
    const who = other && !done ? `${i.holder} s’en occupe` : done ? `Offert par ${i.mine ? 'toi' : i.holder || 'un proche'}, ${agoDate(i.date)}` : '';
    const tags = [
      i.priority && !done && `<b class="badge-prio">${icon('heart')}Coup de cœur</b>`,
      i.wished && !done && `<b class="badge-taken">${i.wished === 'self' ? `Demandé par ${n}` : 'Demandé (noté par un proche)'}</b>`,
      i.publicClaim && i.status === 'kept' && `<b class="badge-taken">Pris via la liste publique${i.publicClaim.name ? ` (${esc(i.publicClaim.name)})` : ''}</b>`,
      i.secret && `<b class="badge-taken">${icon('lock')}${i.secret.names.length ? `Partagée avec ${esc(listWords(i.secret.names))}` : 'Visible par toi uniquement'}</b>`,
    ].filter(Boolean);
    const paid = mine && !i.shared ? (i.paid != null ? `<span>Payé ${esc(amount(i.paid, state.me.user.currency))}</span>` : i.progress === 'chosen' ? facts(i) : '<button type="button" class="link" data-follow="paid">Noter le prix payé</button>') : done ? '' : facts(i);
    return `${wishPicture(id, i)}
        ${tags.length ? `<p class="tags">${tags.join('')}</p>` : ''}
        <h2 class="h2">${esc(i.title)}</h2>
        ${mine ? track(i) : ''}
        ${main}
        <p class="idea-facts">${who ? `<span>${esc(who)}</span>` : ''}${i.status === 'reserved' && i.event ? `<span class="is-soft">Pour ${esc(partyName(i.event))}</span>` : ''}${paid}${done ? '' : wishLink(i) || (i.status === 'kept' || i.progress === 'chosen' ? links(i) : '')}</p>
        ${done ? '' : `${i.details ? `<p class="wish-details">${esc(i.details)}</p>` : ''}${criteriaList(i.criteriaSelf, `Critères écrits par ${ctx.p.name}`)}${criteriaList(i.criteria)}${i.withdrawn ? `<p class="idea-from">${n} a retiré cette demande de sa liste.</p>` : ''}${i.quick ? `<p class="idea-quick">${esc(i.quick)}</p>` : ''}`}
        ${photoStrip(id, i.photos, { removable: !done })}
        ${i.status === 'reserved' && i.shared ? pot(i) : ''}
        ${done && i.mine ? `<div class="liked"><span>Ça lui a plu ?</span>${feedbackButtons(i.feedback)}</div>` : ''}
        ${acts(items)}`;
  };

  const isNew = (i) => i.status === 'new';
  const wishSort = (a, b) => !!b.priority - !!a.priority || (b.wished === 'self') - (a.wished === 'self') || !!b.wished - !!a.wished;
  function paint() {
    drawSheet();
    const list = (rows) => `<ul class="lines">${rows.map(row).join('')}</ul>`;
    const fill = (sel, on, html) => {
      const box = $(sel, root);
      if (!box) return;
      box.hidden = !on;
      box.innerHTML = on ? html : '';
    };
    if (finding) {
      if (!searching) {
        const news = ideas.filter(isNew);
        out.innerHTML = `${notice ? `<p class="notice">${notice}</p>` : ''}${news.length ? `<ul class="ideas ${fresh ? 'ideas-in' : ''}">${news.map(proposal).join('')}</ul><p class="after">Touche une idée pour en savoir plus. Les prix sont des estimations.</p>` : ''}`;
      }
      const askedList = ideas.filter((i) => i.wished && (i.status === 'kept' || i.status === 'reserved')).sort((a, b) => (a.status === 'reserved') - (b.status === 'reserved') || wishSort(a, b));
      fill(
        '[data-asked]',
        askedList.length,
        `<div class="block-head"><h2 class="h2" id="g-asked">${askedList.length > 1 ? `Cadeaux demandés par ${n}` : `Cadeau demandé par ${n}`}</h2><p class="block-say">L’IA ne les répète pas, mais s’en sert pour cerner ses envies.</p></div>${list(askedList)}`
      );
      return;
    }
    const planned = ideas.filter((i) => i.status === 'reserved').sort((a, b) => !!b.mine - !!a.mine);
    // Les cadeaux explicitement demandés ont leur propre section, séparée des simples idées en réserve.
    const wished = ideas.filter((i) => i.status === 'kept' && i.wished).sort(wishSort);
    const kept = ideas.filter((i) => i.status === 'kept' && !i.wished);
    const history = ideas.filter((i) => i.status === 'given');
    fill('[data-blank]', !planned.length && !wished.length && !kept.length, `<h2 class="h2">Pas encore d’idée pour ${n}</h2><p class="block-say">GiftFinder peut t’en proposer d’après ses goûts, ou tu peux noter un cadeau qu’on lui a entendu demander.</p>`);
    fill('[data-planned]', planned.length, `<h2 class="h2" id="g-plan">${planned.length > 1 ? 'Cadeaux prévus' : 'Cadeau prévu'}</h2>${list(planned)}`);
    fill('[data-wished]', wished.length, `<div class="block-head"><h2 class="h2" id="g-wished">${wished.length > 1 ? 'Cadeaux demandés' : 'Cadeau demandé'}</h2><p class="block-say">Explicitement souhaités par ${n} ou notés par un proche.</p></div>${list(wished)}`);
    fill('[data-kept]', kept.length, `<h2 class="h2" id="g-kept">Idées en réserve</h2>${list(kept)}`);
    fill('[data-given]', history.length, fold('given', 'Déjà offerts', String(history.length), list(history), open));
  }

  /** Ouvre le détail d'une idée, ou le remet à jour. Il se ferme si elle n'est plus dans la liste. */
  function drawSheet() {
    if (!shown) return;
    const i = ideas.find((x) => x.id === shown.id);
    if (!i || !['new', 'kept', 'reserved', 'given'].includes(i.status) || (!finding && isNew(i))) return shown.close();
    shown.draw(`<div class="detail" data-id="${i.id}">${isNew(i) ? proposalSheet(i) : keeper(i)}</div>`);
  }
  function openIdea(idea) {
    const s = sheet(ideas.find((x) => x.id === idea).title, () => {
      shown = null;
      asking = null;
      $(`[data-id="${idea}"] [data-open]`, root)?.focus({ preventScroll: true });
    });
    shown = { id: idea, ...s };
    s.box.addEventListener('click', onClick);
    s.box.addEventListener('submit', onSubmit);
    drawSheet();
  }
  paint();

  if (finding) mountFinder();
  function mountFinder() {
    const form = $('[data-ask]', root);
    const ask = form.elements;
    const fastSay = () => ($('[data-fast-say]', root).hidden = !(ask.fast.checked && isLate(ask.occasion.value)));
    // « Sans livraison » suit la fête choisie, tant qu'on n'y a pas touché.
    let touched = last.fast !== null;
    ask.fast.addEventListener('change', () => {
      touched = true;
      fastSay();
    });
    ask.occasion.addEventListener('input', () => {
      if (!touched) ask.fast.checked = isLate(ask.occasion.value);
      fastSay();
    });
    fastSay();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const [, , min, max] = BUDGETS.find(([v]) => v === ask.budget.value);
      asked.set(id, { occasion: ask.occasion.value, budget: ask.budget.value, kind: ask.kind.value, wish: ask.wish.value, fast: ask.fast.checked });
      busy($('.btn-main', form), async () => {
        searching = true;
        out.innerHTML = `<div class="wait"><span class="wait-paper">${paper(ctx.p)}</span><p>${state.me.ai.available ? 'L’IA cherche, compte une vingtaine de secondes.' : 'Recherche en cours…'}</p></div>`;
        let r;
        try {
          r = await api.post(`/people/${id}/ideas`, { occasion: ask.occasion.value, wish: ask.wish.value, kind: ask.kind.value || null, min, max, fast: ask.fast.checked });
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
  }

  const DONE = { kept: 'Idée gardée en réserve.', owned: 'Noté : ne sera plus proposé.', dismissed: 'Idée écartée.', reserved: 'C’est noté, les autres voient que tu t’en occupes.', given: 'Offert. Ce cadeau ne sera plus proposé.' };
  const patch = (idea, body) => api.patch(`/people/${id}/ideas/${idea}`, body);
  const move = async (idea, status, btn, extra = {}) => {
    const old = ideas.find((i) => i.id === idea);
    const before = old?.status || 'new';
    if (before === 'reserved' && status === 'kept' && old.shares.some((s) => !s.me) && !(await confirmBox('D’autres proches participent à ce cadeau. Leurs parts seront effacées.', 'Y renoncer'))) return;
    // Annuler rend aussi la fête, l'étape, le prix et le mot.
    const back = before === 'reserved' ? { event: old.event, progress: old.progress, paid: old.paid, card: old.card, shared: old.shared } : before === 'given' && old.feedback ? { event: old.event, feedback: old.feedback } : {};
    await busy(btn, async () => {
      const r = await patch(idea, { status, ...extra });
      asking = null;
      ideas = r.ideas;
      ctx.update(r.person);
      // Une fois rangée, l'idée n'a plus besoin de son panneau.
      if (shown && status !== 'reserved') shown.close();
      paint();
      toast(DONE[status] || 'C’est annulé.', status === 'new' ? {} : { action: 'Annuler', onAction: () => move(idea, before, null, back) });
    });
  };
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  function onClick(e) {
    if (e.target.closest('[data-add-wish]')) return addIdea(true);
    if (e.target.closest('[data-add-idea]')) return addIdea(false);
    const row = e.target.closest('[data-open]');
    if (row) return openIdea(row.closest('[data-id]').dataset.id);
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
      wf.fill({ title: gift.title, url: gift.url || '', details: gift.details || '', price: gift.priceMax ?? null, currency: gift.currency, criteria: gift.criteria || [] });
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
    else if ('refuse' in b.dataset || 'back' in b.dataset) {
      asking = 'refuse' in b.dataset ? gift.id : null;
      drawSheet();
    } else if ('step' in b.dataset) advance(gift, b);
    else if (b.dataset.follow) busy(b, () => openFollow(id, gift, b.dataset.follow, (r) => apply(r)));
    else if (b.dataset.tweak) swap(gift, b);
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
        open.add('given');
        apply(await patch(gift.id, { feedback: same ? null : b.dataset.feedback }), same ? 'Réponse retirée.' : 'C’est noté : les prochaines idées en tiendront compte.');
      });
    return undefined;
  }
  /** Passe à l'étape suivante. Une fois acheté, le prix se note d'un geste. */
  function advance(gift, b) {
    const { to, body } = nextStep(gift);
    if (to === 'given') return move(gift.id, 'given', b);
    return busy(b, async () => {
      const r = await patch(gift.id, body);
      ideas = r.ideas;
      ctx.update(r.person);
      paint();
      const now = ideas.find((i) => i.id === gift.id);
      const price = to === 'bought' && !now.shared && now.paid == null;
      toast(to === 'bought' ? 'Noté comme acheté.' : 'Noté comme emballé.', {
        action: price ? 'Noter le prix' : 'Annuler',
        onAction: () =>
          price
            ? openFollow(id, now, 'paid', (x) => {
                ideas = x.ideas;
                paint();
              })
            : busy(null, async () => {
                ({ ideas } = await patch(gift.id, { progress: gift.progress }));
                paint();
              }),
      });
    });
  }

  /** Ajouter soi-même une idée, ou un cadeau que la personne a explicitement demandé. */
  function addIdea(asWish = false) {
    const d = dialog(
      `<h2 class="h2">${asWish ? 'Noter un cadeau demandé' : 'Ajouter une idée'}</h2><form class="add-idea">
        <label class="field"><span>Quel cadeau ?</span><input name="title" maxlength="2000" autocomplete="off" required placeholder="Un cours de poterie, ou colle un lien"></label>
        <div class="field"><span>D’où vient l’idée ?</span><div class="seg" role="radiogroup" aria-label="D’où vient l’idée ?"><label><input type="radio" name="from" value="me" ${asWish ? '' : 'checked'}><span>De moi</span></label><label><input type="radio" name="from" value="wish" ${asWish ? 'checked' : ''}><span>${n} l’a demandé</span></label></div></div>
        ${wishFields({ priority: true })}
        ${others.length ? `<details class="who-more" ${asWish ? 'hidden' : ''}><summary>Choisir qui la voit</summary>${viewerFields(others, null)}</details>` : ''}
        <button class="btn btn-main">${asWish ? 'Enregistrer la demande' : 'Garder cette idée'}</button></form>`,
      asWish ? 'Noter un cadeau demandé' : 'Ajouter une idée'
    );
    const f = $('form', d);
    const fields = bindWish(f, 'title');
    const prioWrap = $('.wish-prio', f);
    const syncWishUi = () => {
      const wish = f.elements.from.value === 'wish';
      if ($('.who-more', f)) $('.who-more', f).hidden = wish;
      if (prioWrap) prioWrap.hidden = !wish;
      $('.btn-main', f).textContent = wish ? 'Enregistrer la demande' : 'Garder cette idée';
      $('h2', d).textContent = wish ? 'Noter un cadeau demandé' : 'Ajouter une idée';
    };
    syncWishUi();
    if (asWish) $('.wish-more', f).open = true;
    f.elements.title.focus();
    // Un cadeau demandé est visible de tous les proches : rien à choisir.
    f.addEventListener('change', syncWishUi);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const wish = f.elements.from.value === 'wish';
      busy($('.btn-main', f), async () => {
        const viewers = wish ? null : readViewers(f);
        const r = await api.post(`/people/${id}/${wish ? 'wishes' : 'ideas/own'}`, { ...fields.body(), ...(viewers && { viewers }) });
        ideas = r.ideas;
        d.close();
        ctx.update(r.person);
        paint();
        if (wish) tellLearned($('[data-learned]', root), id, 'Ajouté aux cadeaux demandés.', r, ctx.update);
        else toast(DONE.kept);
      });
    });
  }

  /** « Plutôt comme ça » : la nouvelle idée prend la place de l'ancienne, les autres ne bougent pas. */
  function swap(gift, b) {
    return busy(b, async () => {
      {
        const r = await api.post(`/people/${id}/ideas/${gift.id}/swap`, { tweak: b.dataset.tweak });
        const fresher = r.ideas.find((i) => i.id === r.swapped);
        const place = new Map(ideas.map((i, n) => [i.id, n]));
        place.set(r.swapped, place.get(gift.id));
        ideas = r.ideas.sort((x, y) => (place.get(x.id) ?? -1) - (place.get(y.id) ?? -1));
        ctx.update(r.person);
        if (shown) shown.id = r.swapped;
        paint();
        toast(`À la place : ${fresher.title}.`);
      }
    });
  }
  function onSubmit(e) {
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
    }
  }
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
      ? `<ul class="comment-list">${comments.map((c) => `<li data-cmt="${esc(c.id)}"><div><b>${esc(c.author)}</b><p>${esc(c.text)}</p></div>${c.mine ? `<button type="button" class="icon-btn" data-cmt-del aria-label="Supprimer ce message">${icon('x')}</button>` : ''}</li>`).join('')}</ul>`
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
