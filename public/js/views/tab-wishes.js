// Onglet « Demandes », sur son propre profil : les cadeaux précis qu'on aimerait recevoir.
import { api } from '../api.js';
import { esc, icon, $, busy, toast } from '../ui.js';
import { tellLearned } from '../notes.js';

export async function mount(root, ctx) {
  const { id } = ctx;
  let { wishes } = await api.get(`/people/${id}/wishes`);
  const alone = !ctx.circle.length;
  root.innerHTML = `
    <form class="inline-form"><label class="field"><span>Quel cadeau précis aimerais-tu recevoir ?</span><input name="title" maxlength="140" required autocomplete="off" placeholder="Un jeu vidéo, avec son titre exact"></label><button class="btn btn-main">Ajouter</button></form>
    <p class="jot-out" role="status" data-learned></p>
    ${alone ? `<p class="notice">Personne ne complète encore ton profil : tes demandes ne sont vues de personne. <a href="#/p/${id}/cercle">Inviter un proche</a></p>` : ''}
    <div data-list></div>`;
  const list = $('[data-list]', root);
  const paint = () => {
    list.innerHTML = wishes.length
      ? `<ul class="things">${wishes
          .map(
            (w) => `<li data-id="${w.id}"><span>${esc(w.title)}</span><span class="things-do"><button type="button" class="btn btn-sm" data-have>Je l’ai</button><button type="button" class="icon-btn" data-drop aria-label="Retirer ${esc(w.title)}">${icon('x')}</button></span></li>`
          )
          .join('')}</ul><p class="after">Tes proches voient cette liste en tête de leurs idées. Pour garder la surprise, rien ne te dit si l’un d’eux s’en occupe.</p>`
      : '<div class="empty-in"><p>Rien pour l’instant. Une idée précise a plus de chances de tomber juste : note le titre, la marque ou la taille.</p></div>';
  };
  paint();
  $('form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      const r = await api.post(`/people/${id}/wishes`, { title: f.title.value });
      wishes = r.wishes;
      ctx.update(r.person);
      tellLearned($('[data-learned]', root), id, 'Ajouté.', r, ctx.update);
      f.title.value = '';
      f.title.focus();
      paint();
    });
  });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const have = b.hasAttribute('data-have');
    busy(b, async () => {
      ({ wishes } = await api.del(`/people/${id}/wishes/${b.closest('[data-id]').dataset.id}`, { have }));
      paint();
      toast(have ? 'Noté dans ce que tu as déjà.' : 'Retiré de tes demandes.');
    });
  });
}
