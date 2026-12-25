// Accueil : la prochaine fête, de quoi noter vite, les paquets de chacun, puis une petite question.
import { api } from '../api.js';
import { esc, icon, $, $$, parcel, plural, inDays, de, listWords, toast, dialog, busy } from '../ui.js';
import { personForm, readPersonForm } from './person-form.js';
import { mountInterests } from './interests.js';
import { enrich } from '../notes.js';
import { mountCapture } from '../capture.js';
import { parsePhrase } from '../parse.js';
import { rememberPeople } from '../outbox.js';
import { feedbackButtons } from '../gifts.js';
import { mountGroupInvites } from './groups.js';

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
  if (best.kind === 'custom') {
    const ev = best.item;
    return { title: `${ev.title} ${inDays(ev.in)}`, text: `${ev.person ? `Pour ${to(ev.person)}.` : '<a href="#/occasions">Voir les cadeaux</a>'}` };
  }
  if (best.kind === 'anniversaire') {
    const next = best.item;
    return { title: `Anniversaire ${de(next.p.name)} ${inDays(next.in)}`, text: next.gifts ? `Le cadeau pour ${to(next.p)} est prévu.` : `Il manque un cadeau pour ${to(next.p)}.` };
  }
  const todo = people.filter((p) => !p.events.find((e) => e.kind === 'noel').gifts);
  const title = `Noël ${inDays(christmasIn)}`;
  if (!todo.length) return { title, text: 'Chacun a son cadeau. Bravo.' };
  const names = todo.length > 4 ? `${todo.slice(0, 3).map(to).join(', ')} et <a href="#/occasions">${todo.length - 3} autres</a>` : listWords(todo.map(to));
  return { title, text: `Il manque un cadeau pour ${names}.` };
}

/** Taille du paquet : il grandit avec ce qu'on sait de la personne. */
function size(p, i) {
  const r = Math.min(1, p.likes / 24);
  return `--pw:${Math.round(190 + r * 95 + ((i * 37) % 3) * 14)}px;--ph:${Math.round(170 + r * 130 + ((i * 53) % 4) * 18)}px`;
}

/** Sous chaque paquet, toujours dans le même ordre : où en est le cadeau, puis pour quelle fête. */
function shelfLabel(p, soonest) {
  const e = p.events[0];
  const party = `${e.kind === 'noel' ? 'Noël' : 'Anniversaire'} ${inDays(e.in)}`;
  // La fête annoncée en haut de page ne se répète pas sous chaque paquet.
  const when = e.in === soonest ? [] : [party];
  if (e.gifts) return { ready: true, bits: ['Cadeau prévu', ...when] };
  const ideas = (p.kept || 0) + (p.wishes || 0);
  return { ready: false, bits: [ideas ? plural(ideas, 'idée en réserve', 'idées en réserve') : 'À trouver', ...when] };
}
const shelfHtml = (p, soonest) => {
  const { ready, bits } = shelfLabel(p, soonest);
  return bits.map((b, i) => `<span>${i === 0 && ready ? icon('check') : ''}${esc(b)}</span>`).join('');
};

// ---------------------------------------------------------------- ce qu'il reste à dire

const askRow = (a) =>
  a.ask === 'given'
    ? `<li data-person="${a.person.id}" data-id="${a.id}"><p>As-tu offert <b>${esc(a.title)}</b> à ${esc(a.person.name)} ?</p>
      <div class="row row-tight"><button type="button" class="btn btn-sm btn-main" data-given>Oui</button><button type="button" class="btn btn-sm" data-later>Pas encore</button><button type="button" class="btn btn-sm" data-drop>Finalement non</button></div></li>`
    : `<li data-person="${a.person.id}" data-id="${a.id}"><p><b>${esc(a.title)}</b> a plu à ${esc(a.person.name)} ?</p>
      <div class="row row-tight">${feedbackButtons()}<button type="button" class="link" data-feedback="unknown">Je ne sais pas</button></div></li>`;

function mountAsks(box, asks) {
  if (!asks.length) return;
  box.innerHTML = `<ul class="asks">${askRow(asks[0])}</ul>`;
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
      // Une question à la fois.
      asks = asks.filter((x) => x !== a);
      if (asks.length) li.outerHTML = askRow(asks[0]);
      else box.replaceChildren();
      toast(body.feedback === 'unknown' ? 'D’accord.' : body.feedback ? 'C’est noté : les prochaines idées en tiendront compte.' : body.event ? 'Rangé dans « Autres occasions », sur la page Fêtes.' : 'L’idée reste gardée.');
    });
  });
}

// Une question par semaine, pour que le carnet se remplisse toute l'année. Le genre de note va avec la question.
const QUESTIONS = [
  ['talked', (n) => `De quoi as-tu parlé avec ${n} dernièrement ?`, 'partir bivouaquer cet été'],
  ['likes', (n) => `Qu’est-ce qui occupe les dimanches ${de(n)} en ce moment ?`, 'le jardinage'],
  ['bought', (n) => `As-tu vu quelque chose de nouveau chez ${n} ?`, 'une platine vinyle'],
  ['other', (n) => `Qu’est-ce qui manque à ${n} au quotidien ?`, 'un bon parapluie'],
  ['dislikes', (n) => `Quel cadeau ne ferait pas plaisir à ${n} ?`, 'les bougies parfumées'],
];

function mountQuestion(box, question, people) {
  if (!question) return;
  const { person, n } = question;
  const [kind, ask, hint] = QUESTIONS[n % QUESTIONS.length];
  const pick = people.length > 1 ? `<label class="sr" for="q-who">Pour quel proche ?</label><select id="q-who" name="who">${people.map((p) => `<option value="${esc(p.id)}" ${p.id === person.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : '';
  box.innerHTML = `<form class="question"><label class="jot-ask" for="q-text">${esc(ask(person.name))}</label>
    <div class="question-line">${pick}<input id="q-text" name="text" maxlength="600" autocomplete="off" required placeholder="${esc(hint)}"><button class="btn">Noter</button></div>
    <button type="button" class="link" data-skip>Pas cette semaine</button></form>`;
  const form = $('form', box);
  const { text, who } = form.elements;
  const label = $('.jot-ask', form);
  let manualWho = false;
  const syncLabel = () => {
    const target = people.find((x) => x.id === who?.value) || person;
    label.textContent = ask(target.name);
  };
  if (who) {
    who.addEventListener('change', () => {
      manualWho = true;
      syncLabel();
    });
    text.addEventListener('input', () => {
      if (manualWho) return;
      const detected = parsePhrase(text.value, people).who;
      const next = detected && detected !== 'me' ? detected : person.id;
      if (who.value !== next) {
        who.value = next;
        syncLabel();
      }
    });
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const target = people.find((x) => x.id === who?.value) || person;
    busy($('.btn', form), async () => {
      const { note } = await api.post(`/people/${target.id}/notes`, { kind, text: text.value });
      if (target.id === person.id) {
        await api.del('/question').catch(() => {});
        box.replaceChildren();
      } else {
        text.value = '';
        manualWho = false;
        if (who) {
          who.value = person.id;
          syncLabel();
        }
      }
      toast(`Ajouté aux notes sur ${target.name}.`);
      // L'IA relit en arrière-plan ; en cas de panne, la note est déjà là.
      api.post(`/people/${target.id}/notes/${note.id}/learn`).catch(() => {});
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

const MANY = 6; // en dessous, on voit tout le monde d'un coup d'œil : ni recherche, ni tri, ni filtre

function mountShelf(box, people) {
  let sort = localStorage.getItem(SORT_KEY);
  if (!Object.hasOwn(SORTS, sort)) sort = 'fete';
  let group = 'all';
  const sized = new Map(people.map((p, i) => [p.id, size(p, i)]));
  const activeGroups = Object.entries(GROUPS).filter(([k, [, fn]]) => k === 'all' || people.some(fn));
  const many = people.length > MANY;
  if (!many) sort = 'fete';
  box.innerHTML = `<div class="shelf-head"><h2 class="h2" id="shelf-h">Mes proches</h2><button type="button" class="btn" data-add>${icon('plus')}Ajouter quelqu’un</button></div>${
    many
      ? `<div class="shelf-tools"><label class="sr" for="shelf-find">Chercher un proche</label><span class="find">${icon('search')}<input id="shelf-find" type="search" placeholder="Chercher un proche" autocomplete="off"></span>
        <label class="shelf-sort">Trier par <select id="shelf-sort">${Object.entries(SORTS).map(([k, l]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${activeGroups.length > 2 ? `<div class="group-chips" role="group" aria-label="Filtrer par lien">${activeGroups.map(([k, [l]]) => `<button type="button" class="chip-btn" data-group="${k}" aria-pressed="${k === group}">${l}</button>`).join('')}</div>` : ''}</div>`
      : ''
  }<ul class="pile"></ul><p class="shelf-none" role="status" hidden>Personne dans ce filtre.</p>`;
  const pile = $('.pile', box);
  const soonest = Math.min(...people.map((p) => p.events[0].in));
  const paint = () => {
    pile.innerHTML = `${[...people]
      .sort(ORDER[sort])
      .map(
        (p) => `<li class="spot ${p.pinned ? 'spot-pinned' : ''}" style="${sized.get(p.id)}" data-id="${p.id}"><a class="parcel-link" href="#/p/${p.id}" aria-label="${esc(p.name)}. ${esc(shelfLabel(p).bits.join('. '))}">
          <span class="parcel">${parcel(p)}</span>
          <span class="edge">${shelfHtml(p, soonest)}</span></a></li>`
      )
      .join('')}`;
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
    spot.nextElementSibling.innerHTML = shelfHtml(p, soonest);
  };
}

/** « Trier des cartes » depuis l'accueil : pour qui ? */
function openCardSort(people, self) {
  const byLikes = [...people].sort((a, b) => a.likes - b.likes || byName(a, b));
  const d = dialog(
    `<h2 class="h2">Trier des cartes</h2>
    <p>Pour qui veux-tu préciser les goûts ?</p>
    <ul class="sort-pick">
      ${byLikes
        .map(
          (p) => `<li><a class="sort-pick-item" href="#/p/${p.id}/sort"><span><b>${esc(p.name)}</b><small>${esc(p.likes ? plural(p.likes, 'goût connu', 'goûts connus') : 'Aucun goût noté')}</small></span>${icon('cards')}</a></li>`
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
  const capture = '<div data-capture></div>';
  const mount = (onPerson) => {
    mountCapture($('[data-capture]', root), {
      people,
      self,
      onPerson,
    });
  };

  if (!people.length) {
    // Un proche a déjà relié ce compte à un profil : ses envies passent avant la création d'un premier profil.
    root.innerHTML = `<div data-group-invites></div>${self.followed ? capture : ''}<section class="first">
      <div class="first-text">
        <h1 class="h1">À qui veux-tu faire plaisir ?</h1>
        <p class="lede">Commence par une personne. Son papier cadeau se remplira avec ses goûts.</p>
        <form class="panel" data-new>${personForm(null, { adminGroups })}<div data-interests></div><button class="btn btn-main btn-big">Créer son profil</button></form>
      </div>
      <div class="first-art" aria-hidden="true"><div class="parcel" style="--pw:min(340px,70vw);--ph:min(380px,80vw)" data-blank></div></div>
    </section>${self.followed ? '' : capture}`;
    mountGroupInvites($('[data-group-invites]', root), groupInvites, () => render(root));
    mount();
    const draw = () => ($('[data-blank]', root).innerHTML = parcel({ id: 'blank', name: $('[name=name]', root).value.trim() || 'Qui ?', palette: 0, motifs: {} }));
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
    <section class="shelf" aria-labelledby="shelf-h"></section>
    <section class="learn" aria-labelledby="learn-h"><h2 class="h2" id="learn-h">Mieux connaître tes proches</h2>
      <div data-asks></div>
      <div data-question></div>
      <button type="button" class="btn" data-sort>${icon('cards')}Trier des cartes</button></section>`;
  mountGroupInvites($('[data-group-invites]', root), groupInvites, () => render(root));
  mountAsks($('[data-asks]', root), asks);
  // Une chose à la fois : la question de la semaine attend que les cadeaux offerts aient leur réponse.
  if (!asks.length) mountQuestion($('[data-question]', root), question, people);
  mount(mountShelf($('.shelf', root), people));

  $('[data-sort]', root).addEventListener('click', () => openCardSort(people, self));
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
    location.hash = interests.length ? `#/p/${person.id}/profile` : `#/p/${person.id}/sort`;
    return true;
  });
}
