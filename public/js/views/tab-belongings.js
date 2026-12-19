// Onglet « Déjà là » : ce que la personne possède, pour ne pas l'offrir deux fois.
import { api } from '../api.js';
import { esc, icon, $, busy, toast } from '../ui.js';
import { tellLearned } from '../notes.js';

export async function mount(root, ctx) {
  const { id, self } = ctx;
  let { belongings } = await api.get(`/people/${id}/belongings`);
  root.innerHTML = `
    <form class="inline-form"><label class="field"><span>${self ? 'Qu’est-ce que tu as déjà ?' : `Qu’est-ce que ${esc(ctx.p.name)} a déjà ?`}</span><input name="label" maxlength="120" required autocomplete="off" placeholder="Une platine vinyle"></label><button class="btn btn-main">Ajouter</button></form>
    <p class="jot-out" role="status" data-learned></p>
    <div data-list></div>`;
  const list = $('[data-list]', root);
  const paint = () => {
    list.innerHTML = belongings.length
      ? `<ul class="things">${belongings
          .map((b) => {
            const mine = self || !b.bySelf;
            return `<li data-id="${b.id}"><span>${esc(b.label)}${!self && b.bySelf ? `<small>dit par ${esc(ctx.p.name)}</small>` : ''}</span>${mine ? `<button type="button" class="icon-btn" aria-label="Retirer ${esc(b.label)}">${icon('x')}</button>` : ''}</li>`;
          })
          .join('')}</ul><p class="after">Aucune idée ne ressemblera à ces objets.</p>`
      : '<div class="empty-in"><p>Rien pour l’instant. Ce que tu ajoutes ici ne sera jamais proposé en cadeau. Les achats notés dans le carnet arrivent ici tout seuls.</p></div>';
  };
  paint();
  $('form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      const r = await api.post(`/people/${id}/belongings`, { label: f.label.value });
      belongings = r.belongings;
      ctx.update(r.person);
      tellLearned($('[data-learned]', root), id, 'Ajouté.', r, ctx.update);
      f.label.value = '';
      f.label.focus();
      paint();
    });
  });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    busy(b, async () => {
      ({ belongings } = await api.del(`/people/${id}/belongings/${b.closest('[data-id]').dataset.id}`));
      paint();
      toast('Retiré de la liste.');
    });
  });
}
