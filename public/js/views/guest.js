// Répondre sans compte : un lien reçu, une question, quelques cartes, et c'est fini.
import { api } from '../api.js';
import { esc, icon, $, busy, toast } from '../ui.js';
import { mountCards } from './discover.js';

const COUNT = 10;

export async function render(root, token) {
  const base = `/guest/${token}`;
  const data = await api.get(base);
  const { person, from } = data;
  let { wishes } = data;
  let stop = null;
  const leave = () => {
    stop?.();
    stop = null;
  };
  const show = (html) => {
    leave();
    root.innerHTML = html;
    window.scrollTo(0, 0);
  };

  function ask() {
    show(`<section class="guest">
      <h1 class="h1">Bonjour ${esc(person.name)}</h1>
      <p class="lede">${esc(from)} aimerait t’offrir un cadeau qui te plaise vraiment. Deux minutes suffisent, sans créer de compte.</p>
      <form class="panel"><label class="field"><span>Qu’est-ce qui te ferait plaisir ?</span><input name="title" maxlength="140" autocomplete="off" required placeholder="Une idée vague suffit"></label><button class="btn">Ajouter</button></form>
      <ul class="things" data-list></ul>
      <div class="row"><button type="button" class="btn btn-main btn-big" data-next>Continuer avec ${COUNT} cartes</button></div>
      <p class="after">Tes réponses sont visibles des proches qui préparent tes cadeaux. Leurs idées te restent cachées, pour garder la surprise.</p>
    </section>`);
    const list = $('[data-list]', root);
    const paint = () => (list.innerHTML = wishes.map((w) => `<li data-id="${w.id}"><span>${esc(w.title)}</span><button type="button" class="icon-btn" aria-label="Retirer ${esc(w.title)}">${icon('x')}</button></li>`).join(''));
    paint();
    const form = $('form', root);
    const add = () =>
      busy($('button', form), async () => {
        ({ wishes } = await api.post(`${base}/wishes`, { title: form.elements.title.value }));
        form.elements.title.value = '';
        paint();
        return true;
      });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      add().then(() => form.elements.title.focus());
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b)
        busy(b, async () => {
          ({ wishes } = await api.del(`${base}/wishes/${b.closest('[data-id]').dataset.id}`));
          paint();
        });
    });
    $('[data-next]', root).addEventListener('click', async () => {
      // Une envie tapée mais pas ajoutée ne doit pas se perdre.
      if (form.elements.title.value.trim().length > 1 && !(await add())) return;
      cards().catch((err) => toast(err.message, { kind: 'error' }));
    });
  }

  async function cards() {
    const first = await api.get(`${base}/cards`);
    show('');
    stop = mountCards(root, {
      p: person,
      cards: first.cards,
      base,
      self: true,
      limit: COUNT,
      title: 'Est-ce que ça te plaît ?',
      foot: '<button type="button" class="btn" data-end>J’ai fini</button>',
      onEnd: thanks,
    });
    $('[data-end]', root).addEventListener('click', thanks);
  }

  function thanks() {
    show(`<section class="guest"><h1 class="h1">Merci ${esc(person.name)}</h1>
      <p class="lede">C’est enregistré. ${esc(from)} verra tes réponses au moment de choisir.</p>
      <div class="row"><button type="button" class="btn" data-back>Ajouter une envie</button><button type="button" class="btn" data-more>Répondre à d’autres cartes</button></div>
      <p class="after">Tu peux fermer cette page, et y revenir avec le même lien pendant un mois.</p></section>`);
    $('[data-back]', root).addEventListener('click', ask);
    $('[data-more]', root).addEventListener('click', () => cards().catch((err) => toast(err.message, { kind: 'error' })));
  }

  ask();
  return leave;
}
