// Cadeau demandé : le lien et le prix facultatifs d'un formulaire, et leur affichage.
import { api } from './api.js';
import { state } from './state.js';
import { esc, icon, $, money } from './ui.js';

/** Champs à placer dans un formulaire. bindWish les anime. */
export const wishFields = () => `<details class="wish-more">
    <summary>Un objet précis ? Ajoute un lien et un prix</summary>
    <div class="wish-fields">
      <label class="field"><span>Lien vers l’objet</span><input name="url" inputmode="url" maxlength="2000" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://"></label>
      <label class="field"><span data-price-label></span><input name="price" inputmode="decimal" maxlength="20" autocomplete="off" placeholder="24,90"></label>
    </div>
    <div class="wish-seen" role="status" data-seen></div>
  </details>`;

const priceText = (n) => (n == null ? '' : (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')));

/** Anime les champs : coller un lien remplit le nom et le prix encore vides. nameField : le champ du nom. */
export function bindWish(form, nameField) {
  const box = $('.wish-more', form);
  const seen = $('[data-seen]', box);
  const { [nameField]: name, url, price } = form.elements;
  let currency;
  let read = ''; // dernier lien demandé
  let waiting = false;
  let filled = {}; // ce qui vient de la page, effacé si le lien change
  const setCurrency = (c) => {
    currency = c || state.me.user.currency;
    $('[data-price-label]', box).textContent = `Prix en ${currency}`;
  };
  // Avec un lien, le nom peut venir de la page.
  const need = () => (name.required = box.hidden || !url.value.trim());
  setCurrency();

  async function look() {
    const link = url.value.trim();
    need();
    if (link === read) return;
    read = link;
    if (filled.name && name.value === filled.name) name.value = '';
    if (filled.price && price.value === filled.price) price.value = '';
    filled = {};
    if (!price.value) setCurrency();
    waiting = /\S\.\S/.test(link);
    seen.textContent = waiting ? 'Lecture de la page…' : '';
    if (!waiting) return;
    let page;
    let error = '';
    try {
      page = await api.post('/links/read', { url: link });
    } catch (err) {
      error = err.message;
    }
    if (read !== link) return;
    waiting = false;
    if (error) {
      seen.textContent = error;
      return;
    }
    if (!name.value.trim()) name.value = filled.name = page.title;
    if (!price.value.trim() && page.price != null) {
      price.value = filled.price = priceText(page.price);
      setCurrency(page.currency);
    }
    seen.innerHTML = `${page.image ? `<img class="wish-img" src="${esc(page.image)}" alt="">` : ''}<div><b>${esc(page.title)}</b><p>${page.price != null ? esc(money(page.price, page.price, page.currency)) : 'Prix introuvable sur la page.'}</p></div>`;
  }
  url.addEventListener('change', look);
  url.addEventListener('input', need);
  url.addEventListener('paste', () => setTimeout(look));

  const reset = () => {
    for (const f of [name, url, price]) f.value = '';
    read = '';
    waiting = false;
    filled = {};
    seen.textContent = '';
    box.open = false;
    setCurrency();
    need();
  };
  return {
    /** Corps de la requête. Prix omis tant que la page n'est pas lue : le serveur prendra celui de la page. */
    body: () => {
      const link = url.value.trim();
      const unread = link && (waiting || read !== link);
      return { title: name.value, url: link, price: price.value.trim() || (unread ? undefined : ''), currency };
    },
    reset,
    show(on) {
      box.hidden = !on;
      need();
    },
    /** Reprend une demande déjà écrite, pour en changer le lien ou le prix. */
    fill(w) {
      reset();
      name.value = w.title;
      url.value = read = w.url || '';
      price.value = priceText(w.price);
      if (w.price != null) setCurrency(w.currency);
      need();
      box.open = true;
      url.focus();
    },
  };
}

export const wishPicture = (personId, w) => (w.image ? `<img class="wish-img" src="api/people/${personId}/wishes/${w.id}/image?v=${esc(w.image)}" alt="" loading="lazy">` : '');
export const wishPrice = (w) => (w.price == null ? '' : `<span>${esc(money(w.price, w.price, w.currency))}</span>`);
export const wishLink = (w) => (w.url ? `<a class="link" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">Voir sur ${esc(w.site)}${icon('external')}</a>` : '');
