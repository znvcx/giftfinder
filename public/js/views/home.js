// Accueil : la prochaine occasion, de quoi noter vite, et les paquets de chacun.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, icon, $, parcel, plural, inDays, de, listWords, toast, dialog, busy } from '../ui.js';
import { personForm, readPersonForm } from './person-form.js';
import { mountInterests } from './interests.js';
import { wishFields, bindWish } from '../wish.js';
import { NOTE_LABELS, learnedLine, readAgain, enrich, tellLearned } from '../notes.js';

// Au carnet s'ajoute la demande, vague ou précise, rangée en tête des idées.
const { bought, ...OTHERS } = NOTE_LABELS;
const KINDS = { bought, wish: { verb: 'voudrait recevoir', hint: 'une idée vague, ou un titre exact' }, ...OTHERS };

/** La prochaine fête : Noël ou l'anniversaire le plus proche. */
function occasion(people, christmasIn) {
  const b = people.filter((p) => p.birthdayIn != null).sort((x, y) => x.birthdayIn - y.birthdayIn)[0];
  if (b && b.birthdayIn <= christmasIn) {
    const ready = b.reserved > 0;
    return { title: `Anniversaire ${de(b.name)} ${inDays(b.birthdayIn)}`, text: ready ? 'Un cadeau est déjà prévu.' : 'Aucun cadeau n’est encore prévu.' };
  }
  const todo = people.filter((p) => !p.reserved).map((p) => p.name);
  const title = `Noël ${inDays(christmasIn)}`;
  if (christmasIn > 90) return { title: 'Rien ne presse', text: 'C’est le bon moment pour noter ce que tes proches aiment.' };
  if (!todo.length) return { title, text: 'Chacun a son cadeau. Bravo.' };
  const names = todo.length > 4 ? `${todo.slice(0, 3).join(', ')} et ${todo.length - 3} autres` : listWords(todo);
  return { title, text: `Pas encore de cadeau prévu pour ${names}.` };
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

/** Ses propres envies, ajoutées d'ici : un cadeau, ou un centre d'intérêt. */
function mountMine(box, self) {
  const HINTS = { wish: 'une idée vague, ou un titre exact', like: 'l’escalade, les mangas' };
  let { wishes } = self;
  box.innerHTML = `<form class="jot jot-me">
      <h2 class="jot-ask">Et toi, qu’est-ce qui te ferait plaisir ?</h2>
      <div class="jot-line">
        <label class="sr" for="me-kind">Genre d’envie</label>
        <select id="me-kind" name="kind"><option value="wish">J’aimerais recevoir</option><option value="like">Je m’intéresse à</option></select>
        <label class="sr" for="me-text">Quoi</label>
        <input id="me-text" name="text" maxlength="140" autocomplete="off" required>
        <button class="btn btn-main">Ajouter</button>
      </div>
      ${wishFields()}
      <p class="jot-out" role="status"></p>
      <div class="mine" data-mine></div>
    </form>`;
  const form = $('form', box);
  const out = $('.jot-out', form);
  const wish = bindWish(form, 'text');
  const hint = () => {
    form.text.placeholder = HINTS[form.kind.value];
    wish.show(form.kind.value === 'wish');
  };
  const paint = () => {
    const more = wishes.length - 6;
    $('[data-mine]', form).innerHTML = wishes.length
      ? `<b>Tes demandes</b>${wishes.slice(0, 6).map((w) => `<span class="chip">${esc(w.title)}</span>`).join('')}<a href="#/p/${self.id}/envies">${more > 0 ? `Voir les ${more} autres` : 'Modifier'}</a>`
      : '';
  };
  form.kind.addEventListener('change', hint);
  hint();
  paint();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('button', form), async () => {
      if (form.kind.value === 'wish') {
        const r = await api.post(`/people/${self.id}/wishes`, wish.body());
        wish.reset();
        wishes = r.wishes;
        const base = self.followed ? 'Ajouté. Tes proches le verront en tête de leurs idées.' : `Ajouté. Personne ne complète encore ton profil : <a href="#/p/${self.id}/cercle">invite un proche</a> pour qu’il le voie.`;
        tellLearned(out, self.id, base, r);
        paint();
      } else {
        const d = await api.post(`/people/${self.id}/tastes/quick`, { label: form.text.value });
        const names = d.added.map((x) => d.tastes.find((t) => t.id === x)?.label).filter(Boolean);
        const base = `Ajouté à tes goûts : ${listWords(names.map((n) => `<b>${esc(n)}</b>`))}. <a href="#/p/${self.id}/gouts">Voir mes goûts</a>.`;
        // Déjà dans l'arbre : rien de plus à comprendre.
        if (d.added.some((x) => x.startsWith('c:'))) tellLearned(out, self.id, base, {});
        else {
          out.dataset.turn = Number(out.dataset.turn || 0) + 1;
          out.innerHTML = base;
        }
      }
      form.text.value = '';
      form.text.focus();
    });
  });
}

export async function render(root) {
  const { people, self, christmasIn } = await api.get('/home');

  if (!people.length) {
    // Un proche a déjà relié ce compte à un profil : ses envies passent avant la création d'un premier profil.
    const mine = '<div data-me></div>';
    root.innerHTML = `${self.followed ? mine : ''}<section class="first">
      <div class="first-text">
        <h1 class="h1">À qui veux-tu faire plaisir ?</h1>
        <p class="lede">Commence par une personne. Son papier cadeau est uni : il se remplira de motifs à mesure que tu notes ce qu’elle aime.</p>
        <form class="panel" data-new>${personForm()}<div data-interests></div><button class="btn btn-main btn-big">Créer son profil</button></form>
      </div>
      <div class="first-art" aria-hidden="true"><div class="parcel" style="--pw:min(340px,70vw);--ph:min(380px,80vw)" data-blank></div></div>
    </section>${self.followed ? '' : mine}`;
    mountMine($('[data-me]', root), self);
    const draw = () => ($('[data-blank]', root).innerHTML = parcel({ id: 'blank', name: $('[name=name]', root).value.trim() || 'Qui ?', palette: 0, motifs: {} }));
    draw();
    $('[name=name]', root).addEventListener('input', draw);
    const read = mountInterests($('[data-interests]', root));
    $('[data-new]', root).addEventListener('submit', (e) => create(e, read));
    return;
  }

  const o = occasion(people, christmasIn);
  root.innerHTML = `
    <section class="now">
      <h1 class="h1">${esc(o.title)}</h1>
      <p class="lede">${esc(o.text)}</p>
    </section>
    <form class="jot" data-jot>
      <h2 class="jot-ask">Quelque chose à retenir ?</h2>
      <div class="jot-line">
        <label class="sr" for="jot-who">Personne</label>
        <select id="jot-who" name="who">${people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
        <label class="sr" for="jot-kind">Ce qui s’est passé</label>
        <select id="jot-kind" name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${esc(v.verb)}</option>`).join('')}</select>
        <label class="sr" for="jot-text">Quoi</label>
        <input id="jot-text" name="text" maxlength="600" autocomplete="off" required>
        <button class="btn btn-main">Noter</button>
      </div>
      ${wishFields()}
      <p class="jot-out" role="status"></p>
    </form>
    <div data-me></div>
    <section class="shelf" aria-labelledby="shelf-h">
      <h2 class="sr" id="shelf-h">Mes proches</h2>
      <ul class="pile">
        ${people
          .map(
            (p, i) => `<li class="spot" style="${size(p, i)}" data-id="${p.id}"><a class="parcel-link" href="#/p/${p.id}" aria-label="${esc(p.name)}. ${esc(shelfLabel(p).join('. '))}">
            <span class="parcel">${parcel(p)}</span>
            <span class="edge">${shelfLabel(p).map((b) => `<span>${esc(b)}</span>`).join('')}</span></a></li>`
          )
          .join('')}
        <li class="spot" style="--pw:180px;--ph:170px"><button type="button" class="parcel-link" data-add><span class="parcel parcel-new">${icon('plus')}</span><span class="edge"><span>Ajouter quelqu’un</span></span></button></li>
      </ul>
    </section>`;

  mountMine($('[data-me]', root), self);
  const form = $('[data-jot]', root);
  const wish = bindWish(form, 'text');
  const hint = () => {
    form.text.placeholder = KINDS[form.kind.value].hint;
    wish.show(form.kind.value === 'wish');
  };
  form.kind.addEventListener('change', hint);
  hint();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const who = people.find((p) => p.id === form.who.value);
    const out = $('.jot-out', form);
    const redraw = (p) => {
      const spot = $(`[data-id="${who.id}"] .parcel`, root);
      if (!spot) return;
      spot.innerHTML = parcel(p);
      spot.nextElementSibling.innerHTML = shelfLabel(p).map((b) => `<span>${esc(b)}</span>`).join('');
    };
    busy($('button', form), async () => {
      if (form.kind.value === 'wish') {
        const r = await api.post(`/people/${who.id}/wishes`, wish.body());
        wish.reset();
        form.text.focus();
        redraw(r.person);
        tellLearned(out, who.id, `Ajouté aux cadeaux demandés. <a href="#/p/${who.id}/idees">Voir les idées pour ${esc(who.name)}</a>.`, r, redraw);
        return;
      }
      out.dataset.turn = Number(out.dataset.turn || 0) + 1;
      const r = await api.post(`/people/${who.id}/notes`, { kind: form.kind.value, text: form.text.value });
      form.text.value = '';
      form.text.focus();
      const say = (note, waiting) => (out.innerHTML = `Noté dans le carnet ${esc(de(who.name))}. ${waiting ? 'L’IA relit la note…' : learnedLine(note)}`);
      say(r.note, state.me.ai.available);
      redraw(r.person);
      if (state.me.ai.available) {
        const again = await readAgain(who.id, r.note);
        say(again.note, false);
        redraw(again.person || r.person);
      }
    });
  });

  $('[data-add]', root).addEventListener('click', () => {
    const d = dialog(`<h2 class="h2">Ajouter quelqu’un</h2><form data-new>${personForm()}<div data-interests></div><button class="btn btn-main">Créer son profil</button></form>`, 'Ajouter quelqu’un');
    const read = mountInterests($('[data-interests]', d));
    $('form', d).addEventListener('submit', async (e) => {
      if (await create(e, read)) d.close();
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
    location.hash = interests.length ? `#/p/${person.id}/gouts` : `#/p/${person.id}/trier`;
    return true;
  });
}
