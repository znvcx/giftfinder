// Onglet « Demandes », sur son propre profil : ce qu'on aimerait recevoir, idée vague ou objet précis.
import { api } from '../api.js';
import { esc, icon, $, busy, toast } from '../ui.js';
import { tellLearned } from '../notes.js';
import { wishFields, bindWish, wishPicture, wishPrice, wishLink, criteriaList, editWish } from '../wish.js';

export async function mount(root, ctx) {
  const { id } = ctx;
  let { wishes } = await api.get(`/people/${id}/wishes`);
  const alone = !ctx.circle.length;
  root.innerHTML = `
    <form class="inline-form wish-form"><label class="field"><span>Qu’aimerais-tu recevoir ?</span><input name="title" maxlength="140" required autocomplete="off" placeholder="Une idée vague, ou un titre exact"></label><button class="btn btn-main">Ajouter</button>${wishFields()}</form>
    <p class="jot-out" role="status" data-learned></p>
    ${alone ? `<p class="notice">Personne ne complète encore ton profil : tes demandes ne sont vues de personne. <a href="#/p/${id}/circle">Inviter un proche</a></p>` : ''}
    <div data-list></div>`;
  const list = $('[data-list]', root);
  const precise = (w) => w.price != null || w.url;
  const paint = () => {
    list.innerHTML = wishes.length
      ? `<ul class="things">${wishes
          .map(
            (w) => `<li class="wish" data-id="${w.id}">${wishPicture(id, w)}<div class="kept-main"><span>${esc(w.title)}</span>${precise(w) ? `<p class="idea-facts">${wishPrice(w)}${wishLink(w)}</p>` : ''}${w.details ? `<p class="wish-details">${esc(w.details)}</p>` : ''}${criteriaList(w.criteria)}</div><span class="things-do"><button type="button" class="btn btn-sm" data-edit aria-label="Modifier ${esc(w.title)}">Modifier</button><button type="button" class="btn btn-sm" data-have>Je l’ai</button><button type="button" class="icon-btn" data-drop aria-label="Retirer ${esc(w.title)}">${icon('x')}</button></span></li>`
          )
          .join('')}</ul><p class="after">Tes proches voient cette liste en tête de leurs idées. Pour garder la surprise, rien ne te dit si l’un d’eux s’en occupe.</p>`
      : '<div class="empty-in"><p>Rien pour l’instant. Une idée vague suffit. Note les critères qui comptent, ou ajoute un lien et un prix : tes proches trouveront exactement le bon.</p></div>';
  };
  paint();
  const form = $('form', root);
  const wish = bindWish(form, 'title');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      const r = await api.post(`/people/${id}/wishes`, wish.body());
      wishes = r.wishes;
      ctx.update(r.person);
      tellLearned($('[data-learned]', root), id, 'Ajouté.', r, ctx.update);
      wish.reset();
      f.title.focus();
      paint();
    });
  });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-edit')) {
      const w = wishes.find((x) => x.id === b.closest('[data-id]').dataset.id);
      editWish(id, w, (r) => {
        wishes = r.wishes;
        ctx.update(r.person);
        paint();
        $(`[data-id="${w.id}"] [data-edit]`, list)?.focus({ preventScroll: true });
        if (r.wishes.find((x) => x.id === w.id)?.title === w.title) toast('Demande modifiée.');
        else tellLearned($('[data-learned]', root), id, 'Demande modifiée.', r, ctx.update);
      });
      return;
    }
    const have = b.hasAttribute('data-have');
    busy(b, async () => {
      ({ wishes } = await api.del(`/people/${id}/wishes/${b.closest('[data-id]').dataset.id}`, { have }));
      paint();
      toast(have ? 'Noté dans ce que tu as déjà.' : 'Retiré de tes demandes.');
    });
  });
}
