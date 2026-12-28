// Liste de souhaits publique (lecture seule + réservation anonyme pour les proches sans compte).
import { api } from '../api.js';
import { esc, icon, $, busy, money, toast, dialog } from '../ui.js';

export async function render(root, token) {
  const base = `/wishlist/${token}`;
  let data = await api.get(base);

  const paint = () => {
    const { person, from, own, wishes } = data;
    root.innerHTML = `<section class="pub-wishes">
      <h1 class="h1">Liste de ${esc(person)}</h1>
      <p class="lede">${own ? 'C’est ta liste, telle que tes proches la lisent. Ce qu’ils réservent reste caché pour toi.' : `Partagée par ${esc(from)}. Tu peux indiquer ce que tu prends pour éviter les doublons — ${esc(person)} ne verra jamais qui réserve quoi.`}</p>
      ${
        wishes.length
          ? `<ul class="things pub-wish-list">${wishes
              .map(
                (w) => `<li class="wish ${w.claimed ? 'wish-claimed' : ''}" data-id="${esc(w.id)}">
                  ${w.image ? `<img class="wish-img" src="api${base}/${esc(w.id)}/image?v=${esc(w.image)}" alt="" loading="lazy">` : ''}
                  <div class="kept-main">
                    <span>${w.priority ? `<b class="badge-prio">${icon('heart')}Coup de cœur</b> ` : ''}${esc(w.title)}</span>
                    ${w.price != null || w.url ? `<p class="idea-facts">${w.price != null ? `<span>${esc(money(w.price, w.price, w.currency))}</span>` : ''}${w.url ? `<a class="link" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">Voir sur ${esc(w.site || 'le site')}${icon('external')}</a>` : ''}</p>` : ''}
                    ${w.details ? `<p class="wish-details">${esc(w.details)}</p>` : ''}
                    ${w.criteria?.length ? `<div class="criteria"><b>Critères importants</b><ul>${w.criteria.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
                  </div>
                  ${
                    own
                      ? ''
                      : `<div class="pub-claim">${
                          w.claimed
                            ? w.claimedExternally
                              ? `<span class="badge-taken">Déjà pris</span><button type="button" class="link" data-unclaim>Libérer</button>`
                              : `<span class="badge-taken">Déjà pris</span>`
                            : `<button type="button" class="btn btn-main btn-sm" data-claim>Je prends ça</button>`
                        }</div>`
                  }
                </li>`
              )
              .join('')}</ul>`
          : '<div class="empty-in"><p>Cette liste est vide pour le moment.</p></div>'
      }
    </section>`;
  };
  paint();

  root.addEventListener('click', (e) => {
    const claim = e.target.closest('[data-claim]');
    const unclaim = e.target.closest('[data-unclaim]');
    if (claim) {
      const id = claim.closest('[data-id]').dataset.id;
      const w = data.wishes.find((x) => x.id === id);
      const d = dialog(
        `<h2 class="h2">Réserver ce cadeau</h2><p><b>${esc(w.title)}</b></p><form><label class="field"><span>Ton prénom (facultatif, pour les autres proches)</span><input name="name" maxlength="40" autocomplete="off" placeholder="Tante Claire"></label><p class="hint-text">Cette réservation ne sera jamais montrée à ${esc(data.person)}.</p><button class="btn btn-main">Confirmer</button></form>`,
        'Réserver ce cadeau'
      );
      $('form', d).addEventListener('submit', (ev) => {
        ev.preventDefault();
        busy($('button', d), async () => {
          data = await api.post(`${base}/${id}/claim`, { claim: true, name: $('input', d).value });
          d.close();
          paint();
          toast('Merci, c’est réservé !');
        });
      });
    } else if (unclaim) {
      const id = unclaim.closest('[data-id]').dataset.id;
      busy(unclaim, async () => {
        data = await api.post(`${base}/${id}/claim`, { claim: false });
        paint();
        toast('Cadeau libéré.');
      });
    }
  });
}
