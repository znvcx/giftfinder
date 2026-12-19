// Accueil : la prochaine fête, de quoi noter vite, ce qu'il reste à dire, et les paquets de chacun.
import { api } from '../api.js';
import { esc, icon, $, $$, parcel, plural, inDays, de, listWords, toast, dialog, busy } from '../ui.js';
import { personForm, readPersonForm } from './person-form.js';
import { mountInterests } from './interests.js';
import { enrich } from '../notes.js';
import { mountCapture } from '../capture.js';
import { rememberPeople } from '../outbox.js';
import { feedbackButtons } from '../gifts.js';
import { editWish } from '../wish.js';
import { mountGroupInvites } from './groups.js';

const LATE = 5; // à partir de là, une livraison n'arrive plus à temps
const to = (p) => `<a href="#/p/${p.id}/ideas">${esc(p.name)}</a>`;

/** La prochaine fête : Noël ou l'anniversaire le plus proche. text est du HTML. */
function occasion(people, christmasIn, customEvents = []) {
  const nextBday = people.flatMap((p) => p.events.filter((e) => e.kind === 'anniversaire').map((e) => ({ p, ...e }))).sort((a, b) => a.in - b.in)[0];
  const nextCustom = customEvents.filter((e) => e.in >= 0).sort((a, b) => a.in - b.in)[0];
  const candidates = [
    { kind: 'noel', in: christmasIn },
    ...(nextBday ? [{ kind: 'anniversaire', in: nextBday.in, item: nextBday }] : []),
    ...(nextCustom ? [{ kind: 'custom', in: nextCustom.in, item: nextCustom }] : []),
  ].sort((a, b) => a.in - b.in);
  const best = candidates[0];
  const left = best.in;
  if (left > 90) return { title: 'Rien ne presse', text: 'C’est le bon moment pour noter ce que tes proches aiment.' };
  const late = left <= LATE ? ' Les idées proposées se passent de livraison.' : '';
  if (best.kind === 'custom') {
    const ev = best.item;
    return { title: `${ev.title} ${inDays(ev.in)}`, text: `${ev.person ? `Pour ${to(ev.person)}.` : 'Retrouve cette fête dans le tableau des fêtes.'}${late}` };
  }
  if (best.kind === 'anniversaire') {
    const next = best.item;
    return { title: `Anniversaire ${de(next.p.name)} ${inDays(next.in)}`, text: next.gifts ? `Un cadeau est déjà prévu pour ${to(next.p)}.` : `Aucun cadeau n’est encore prévu pour ${to(next.p)}.${late}` };
  }
  const todo = people.filter((p) => !p.events.find((e) => e.kind === 'noel').gifts);
  const title = `Noël ${inDays(christmasIn)}`;
  if (!todo.length) return { title, text: 'Chacun a son cadeau. Bravo.' };
  const names = todo.length > 4 ? `${todo.slice(0, 3).map(to).join(', ')} et <a href="#/occasions">${todo.length - 3} autres</a>` : listWords(todo.map(to));
  return { title, text: `Pas encore de cadeau prévu pour ${names}.${late}` };
}

/** Taille du paquet : il grandit avec ce qu'on sait de la personne. */
function size(p, i) {
  const r = Math.min(1, p.likes / 24);
  return `--pw:${Math.round(190 + r * 95 + ((i * 37) % 3) * 14)}px;--ph:${Math.round(170 + r * 130 + ((i * 53) % 4) * 18)}px`;
}

const shelfLabel = (p) => {
  const bits = [];
  if (p.birthdayIn != null && p.birthdayIn <= 60) bits.push(`Anniversaire ${inDays(p.birthdayIn)}`);
  if (p.wishes) bits.push(plural(p.wishes, 'cadeau demandé', 'cadeaux demandés'));
  if (p.reserved) bits.push(plural(p.reserved, 'cadeau prévu', 'cadeaux prévus'));
  else if (p.kept) bits.push(plural(p.kept, 'idée gardée', 'idées gardées'));
  if (bits.length > 2) bits.length = 2;
  if (bits.length < 2) bits.push(p.likes ? plural(p.likes, 'goût connu', 'goûts connus') : 'Papier encore uni');
  return bits;
};

// ---------------------------------------------------------------- ce qu'il reste à dire

const askRow = (a) =>
  a.ask === 'given'
    ? `<li data-person="${a.person.id}" data-id="${a.id}"><p>As-tu offert <b>${esc(a.title)}</b> à ${esc(a.person.name)} ?</p>
      <div class="row row-tight"><button type="button" class="btn btn-sm btn-main" data-given>Oui</button><button type="button" class="btn btn-sm" data-later>Pas encore</button><button type="button" class="btn btn-sm" data-drop>Finalement non</button></div></li>`
    : `<li data-person="${a.person.id}" data-id="${a.id}"><p><b>${esc(a.title)}</b> a plu à ${esc(a.person.name)} ?</p>
      <div class="row row-tight">${feedbackButtons()}<button type="button" class="link" data-feedback="unknown">Je ne sais pas</button></div></li>`;

function mountAsks(box, asks) {
  if (!asks.length) return;
  box.innerHTML = `<ul class="asks">${asks.map(askRow).join('')}</ul>`;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    const li = b?.closest('[data-id]');
    if (!li) return;
    const a = asks.find((x) => x.id === li.dataset.id);
    const body = b.dataset.feedback ? { feedback: b.dataset.feedback } : 'given' in b.dataset ? { status: 'given' } : 'later' in b.dataset ? { event: 'autre' } : { status: 'kept' };
    busy(b, async () => {
      await api.patch(`/people/${a.person.id}/ideas/${a.id}`, body);
      // Offert : autant demander tout de suite si ça a plu.
      if (body.status === 'given') {
        li.outerHTML = askRow({ ...a, ask: 'feedback' });
        $(`[data-id="${a.id}"] button`, box)?.focus();
        return;
      }
      li.remove();
      if (!$('li', box)) box.replaceChildren();
      toast(body.feedback === 'unknown' ? 'D’accord.' : body.feedback ? 'C’est noté : les prochaines idées en tiendront compte.' : body.event ? 'Rangé dans « Autres occasions », sur la page des fêtes.' : 'L’idée reste gardée.');
    });
  });
}

// Une question par semaine, pour que le carnet se remplisse toute l'année. Le genre de note va avec la question.
const QUESTIONS = [
  ['talked', (n) => `De quoi as-tu parlé avec ${n} dernièrement ?`, 'partir bivouaquer cet été'],
  ['likes', (n) => `Qu’est-ce qui occupe les dimanches ${de(n)} en ce moment ?`, 'le jardinage'],
  ['bought', (n) => `As-tu vu quelque chose de nouveau chez ${n} ?`, 'une platine vinyle'],
  ['other', (n) => `Qu’est-ce qui manque à ${n} au quotidien ?`, 'un bon parapluie'],
  ['dislikes', (n) => `Quel cadeau ne ferait pas plaisir à ${n} ?`, 'les bougies parfumées'],
];

function mountQuestion(box, question) {
  if (!question) return;
  const { person, n } = question;
  const [kind, ask, hint] = QUESTIONS[n % QUESTIONS.length];
  box.innerHTML = `<form class="question"><label class="jot-ask" for="q-text">${esc(ask(person.name))}</label>
    <div class="question-line"><input id="q-text" name="text" maxlength="600" autocomplete="off" required placeholder="${esc(hint)}"><button class="btn">Noter</button></div>
    <button type="button" class="link" data-skip>Pas cette semaine</button></form>`;
  const form = $('form', box);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.btn', form), async () => {
      const { note } = await api.post(`/people/${person.id}/notes`, { kind, text: form.elements.text.value });
      await api.del('/question').catch(() => {});
      box.replaceChildren();
      toast(`Noté dans le carnet ${de(person.name)}.`);
      // L'IA relit en arrière-plan ; en cas de panne, la note est déjà là.
      api.post(`/people/${person.id}/notes/${note.id}/learn`).catch(() => {});
    });
  });
  $('[data-skip]', form).addEventListener('click', (e) =>
    busy(e.currentTarget, async () => {
      await api.del('/question');
      box.replaceChildren();
    })
  );
}

// ---------------------------------------------------------------- l'étagère

const SORTS = { fete: 'Prochaine fête', nom: 'Prénom', ajout: 'Ordre d’ajout' };
const SORT_KEY = 'gf-tri';
const GROUPS = {
  all: ['Tous', () => true],
  famille: ['Famille', (p) => ['conjoint', 'enfant', 'parent', 'fratrie', 'petit-enfant', 'grand-parent', 'famille'].includes(p.relation)],
  amis: ['Amis', (p) => p.relation === 'ami'],
  collegues: ['Collègues', (p) => p.relation === 'collegue'],
  autres: ['Autres', (p) => p.relation === 'autre'],
};
const byName = (a, b) => a.name.localeCompare(b.name, 'fr');
// Épinglés d'abord, puis la fête la plus proche, et à date égale ceux qui n'ont pas encore leur cadeau.
const pinFirst = (fn) => (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || fn(a, b);
const ORDER = {
  fete: pinFirst((a, b) => a.events[0].in - b.events[0].in || !!a.events[0].gifts - !!b.events[0].gifts || byName(a, b)),
  nom: pinFirst(byName),
  ajout: pinFirst(() => 0),
};
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function mountShelf(box, people, groups = []) {
  let sort = localStorage.getItem(SORT_KEY);
  if (!Object.hasOwn(SORTS, sort)) sort = 'fete';
  let group = 'all';
  const sized = new Map(people.map((p, i) => [p.id, size(p, i)]));
  const activeGroups = Object.entries(GROUPS).filter(([k, [, fn]]) => k === 'all' || people.some(fn));
  const groupsBtn = `<a class="btn btn-sm" href="#/groups">${icon('users')}Groupes${groups.length ? ` (${groups.length})` : ''}</a>`;
  box.innerHTML = `<div class="shelf-head"><h2 class="h2" id="shelf-h">Mes proches</h2><div class="shelf-tools">${
    people.length > 3
      ? `<label class="sr" for="shelf-find">Chercher un proche</label><span class="find">${icon('search')}<input id="shelf-find" type="search" placeholder="Chercher" autocomplete="off"></span>
      <label class="sr" for="shelf-sort">Trier par</label><select id="shelf-sort">${Object.entries(SORTS).map(([k, l]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${l}</option>`).join('')}</select>`
      : ''
  }${groupsBtn}</div></div>${
    activeGroups.length > 2
      ? `<div class="group-chips" role="group" aria-label="Filtrer par groupe">${activeGroups.map(([k, [l]]) => `<button type="button" class="chip-btn" data-group="${k}" aria-pressed="${k === group}">${l}</button>`).join('')}</div>`
      : ''
  }<ul class="pile"></ul><p class="shelf-none" role="status" hidden>Personne dans ce filtre.</p>`;
  const pile = $('.pile', box);
  const paint = () => {
    pile.innerHTML = `${[...people]
      .sort(ORDER[sort])
      .map(
        (p) => `<li class="spot ${p.pinned ? 'spot-pinned' : ''}" style="${sized.get(p.id)}" data-id="${p.id}"><a class="parcel-link" href="#/p/${p.id}" aria-label="${esc(p.name)}. ${esc(shelfLabel(p).join('. '))}">
          <span class="parcel">${parcel(p)}</span>
          <span class="edge">${p.pinned ? '<b class="pin-dot" title="Épinglé">★</b> ' : ''}${shelfLabel(p).map((b) => `<span>${esc(b)}</span>`).join('')}</span></a></li>`
      )
      .join('')}
      <li class="spot" style="--pw:180px;--ph:170px"><button type="button" class="parcel-link" data-add><span class="parcel parcel-new">${icon('plus')}</span><span class="edge"><span>Ajouter quelqu’un</span></span></button></li>`;
  };
  paint();
  const find = $('#shelf-find', box);
  const filter = () => {
    const want = plain(find?.value.trim() || '');
    const matchGroup = GROUPS[group]?.[1] || (() => true);
    const shown = $$('[data-id]', pile).filter((li) => {
      const p = people.find((x) => x.id === li.dataset.id);
      li.hidden = !plain(p.name).includes(want) || !matchGroup(p);
      return !li.hidden;
    });
    $('.shelf-none', box).hidden = shown.length > 0;
  };
  find?.addEventListener('input', filter);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-group]');
    if (!b) return;
    group = b.dataset.group;
    for (const x of $$('[data-group]', box)) x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
    filter();
  });
  $('#shelf-sort', box)?.addEventListener('change', (e) => {
    sort = e.target.value;
    localStorage.setItem(SORT_KEY, sort);
    paint();
    filter();
  });
  /** Un profil a changé : seul son paquet est redessiné. */
  return (p) => {
    const i = people.findIndex((x) => x.id === p.id);
    if (i < 0) return;
    people[i] = p;
    const spot = $(`[data-id="${p.id}"] .parcel`, pile);
    if (!spot) return;
    spot.innerHTML = parcel(p);
    spot.nextElementSibling.innerHTML = shelfLabel(p).map((b) => `<span>${esc(b)}</span>`).join('');
  };
}

const MINE_LIMIT = 3;

/** Ses propres demandes, rappelées sous la barre de saisie. */
function paintMine(box, self, wishes) {
  const shown = wishes.slice(0, MINE_LIMIT);
  const more = wishes.length > MINE_LIMIT;
  box.innerHTML = wishes.length
    ? `<div class="mine"><b>Tes demandes</b>${shown.map((w) => `<button type="button" class="chip" data-wish="${esc(w.id)}">${esc(w.title)}</button>`).join('')}${more ? '<span class="mine-more" aria-label="Autres demandes">…</span>' : ''}<a href="#/p/${self.id}/wishes">Afficher</a></div>`
    : '';
  box.onclick = (e) => {
    const b = e.target.closest('[data-wish]');
    if (!b) return;
    const w = wishes.find((x) => x.id === b.dataset.wish);
    if (!w) return;
    editWish(self.id, w, (r) => {
      self.wishes = r.wishes;
      paintMine(box, self, r.wishes);
      $(`[data-wish="${w.id}"]`, box)?.focus({ preventScroll: true });
      toast('Demande modifiée.');
    });
  };
}

function openCardSort(people, self, selectedWho) {
  if (selectedWho === 'me' || !people.length) {
    location.hash = `#/p/${self.id}/sort`;
    return;
  }
  if (selectedWho) {
    location.hash = `#/p/${selectedWho}/sort`;
    return;
  }
  if (people.length === 1) {
    location.hash = `#/p/${people[0].id}/sort`;
    return;
  }
  const byLikes = [...people].sort((a, b) => a.likes - b.likes || byName(a, b));
  const d = dialog(
    `<h2 class="h2">Trier des cartes</h2>
    <p>Pour qui veux-tu préciser les goûts ?</p>
    <ul class="sort-pick">
      ${byLikes
        .map(
          (p) => `<li><a class="sort-pick-item" href="#/p/${p.id}/sort"><span><b>${esc(p.name)}</b><small>${esc(p.likes ? plural(p.likes, 'goût connu', 'goûts connus') : 'Papier encore uni')}</small></span>${icon('cards')}</a></li>`
        )
        .join('')}
      <li><a class="sort-pick-item" href="#/p/${self.id}/sort"><span><b>Moi</b><small>Préciser mes propres goûts</small></span>${icon('cards')}</a></li>
    </ul>`,
    'Trier des cartes'
  );
  d.addEventListener('click', (e) => {
    if (e.target.closest('a[href]')) d.close();
  });
}

export async function render(root) {
  const { people, self, groups = [], groupInvites = [], christmasIn, customEvents = [], asks, question } = await api.get('/home');
  const adminGroups = groups.filter((g) => g.isOwner);
  rememberPeople(people, self);
  const capture = '<div data-capture></div><div data-mine></div>';
  const mount = (onPerson) => {
    const mine = $('[data-mine]', root);
    paintMine(mine, self, self.wishes);
    mountCapture($('[data-capture]', root), {
      people,
      self,
      onPerson,
      onWishes: (w) => {
        self.wishes = w;
        paintMine(mine, self, w);
      },
      onSort: (who) => openCardSort(people, self, who),
    });
  };

  if (!people.length) {
    // Un proche a déjà relié ce compte à un profil : ses envies passent avant la création d'un premier profil.
    root.innerHTML = `<div data-group-invites></div>${self.followed ? capture : ''}<section class="first">
      <div class="first-text">
        <h1 class="h1">À qui veux-tu faire plaisir ?</h1>
        <p class="lede">Commence par une personne. Son papier cadeau est uni : il se remplira de motifs à mesure que tu notes ce qu’elle aime.</p>
        <form class="panel" data-new>${personForm(null, { adminGroups })}<div data-interests></div><button class="btn btn-main btn-big">Créer son profil</button></form>
      </div>
      <div class="first-art" aria-hidden="true"><div class="parcel" style="--pw:min(340px,70vw);--ph:min(380px,80vw)" data-blank></div></div>
    </section>${self.followed ? '' : capture}`;
    mountGroupInvites($('[data-group-invites]', root), groupInvites, () => render(root));
    mount();
    const draw = () => ($('[data-blank]', root).innerHTML = parcel({ id: 'blank', name: $('[name=name]', root).value.trim() || 'Qui ?', palette: 0, motifs: {} }));
    draw();
    $('[name=name]', root).addEventListener('input', draw);
    const read = mountInterests($('[data-interests]', root));
    $('[data-new]', root).addEventListener('submit', (e) => create(e, read));
    return;
  }

  const o = occasion(people, christmasIn, customEvents);
  root.innerHTML = `
    <div data-group-invites></div>
    <section class="now">
      <h1 class="h1">${esc(o.title)}</h1>
      <p class="lede">${o.text}</p>
    </section>
    ${capture}
    <div data-asks></div>
    <div data-question></div>
    <section class="shelf" aria-labelledby="shelf-h"></section>`;
  mountGroupInvites($('[data-group-invites]', root), groupInvites, () => render(root));
  mountAsks($('[data-asks]', root), asks);
  // Une chose à la fois : la question de la semaine attend que les cadeaux offerts aient leur réponse.
  if (!asks.length) mountQuestion($('[data-question]', root), question);
  mount(mountShelf($('.shelf', root), people, groups));

  $('.shelf', root).addEventListener('click', (e) => {
    if (!e.target.closest('[data-add]')) return;
    const d = dialog(`<h2 class="h2">Ajouter quelqu’un</h2><form data-new>${personForm(null, { adminGroups })}<div data-interests></div><button class="btn btn-main">Créer son profil</button></form>`, 'Ajouter quelqu’un');
    const read = mountInterests($('[data-interests]', d));
    $('form', d).addEventListener('submit', async (ev) => {
      if (await create(ev, read)) d.close();
    });
  });
}

async function create(e, read) {
  e.preventDefault();
  const form = e.currentTarget;
  return busy($('button.btn-main', form), async () => {
    const interests = read();
    const { person } = await api.post('/people', { ...readPersonForm(form), interests });
    if (interests.length) enrich(person.id);
    toast(`Le profil ${de(person.name)} est créé.`);
    // Des goûts déjà écrits : droit au profil. Sinon, les cartes aident à commencer.
    location.hash = interests.length ? `#/p/${person.id}/tastes` : `#/p/${person.id}/sort`;
    return true;
  });
}
