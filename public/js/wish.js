// Cadeau demandé : les critères, le lien et le prix facultatifs d'un formulaire, et leur affichage.
import { api } from './api.js';
import { state } from './state.js';
import { esc, icon, $, money, dialog, busy, toast } from './ui.js';

/** Ce qui fait un cadeau réussi, un critère par ligne. */
export const criteriaField = (lines = []) => `<label class="field field-criteria"><span>Critères importants, un par ligne</span><textarea name="criteria" rows="3" maxlength="2000" placeholder="Accoudoirs réglables&#10;Moins de 60 cm de large">${esc(lines.join('\n'))}</textarea></label>`;

/** Champs à placer dans un formulaire. bindWish les anime. */
export const wishFields = ({ priority = false } = {}) => `<details class="wish-more">
    <summary>Description, lien, prix ou critères</summary>
    <div class="wish-fields">
      ${priority ? `<label class="tick wish-prio"><input type="checkbox" name="priority"><span>Coup de cœur (prioritaire)<small>Remonte en tête de la liste pour tes proches.</small></span></label>` : ''}
      <label class="field field-details"><span>Description (facultatif)</span><textarea name="details" rows="2" maxlength="500" placeholder="Couleur, modèle, où tu l’as vu…"></textarea></label>
      <label class="field"><span>Lien vers l’objet</span><input name="url" inputmode="url" maxlength="2000" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://"></label>
      <label class="field"><span data-price-label></span><input name="price" inputmode="decimal" maxlength="20" autocomplete="off" placeholder="24,90"></label>
      ${criteriaField()}
    </div>
    <div class="wish-seen" role="status" data-seen></div>
  </details>`;

const priceText = (n) => (n == null ? '' : (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')));
const looksLikeUrl = (v) => {
  const s = String(v ?? '').trim();
  return /^https?:\/\/\S+$/i.test(s) || /^www\.[^\s/]+\.\S+$/i.test(s) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/\S+$/i.test(s);
};

/** Anime les champs : coller un lien remplit le nom et le prix encore vides. nameField : le champ du nom. */
export function bindWish(form, nameField) {
  const box = $('.wish-more', form);
  const seen = $('[data-seen]', box);
  const { [nameField]: name, url, price, criteria, details } = form.elements;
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
  const absorbUrl = () => {
    const raw = name.value.trim();
    if (box.hidden || url.value.trim() || !looksLikeUrl(raw)) return false;
    url.value = raw;
    name.value = '';
    box.open = true;
    need();
    return true;
  };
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
  name.addEventListener('change', () => {
    if (absorbUrl()) look();
  });
  name.addEventListener('paste', () => setTimeout(() => {
    if (absorbUrl()) look();
  }));

  const reset = () => {
    for (const f of [name, url, price, criteria, details]) if (f) f.value = '';
    if (form.elements.priority) form.elements.priority.checked = false;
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
      absorbUrl();
      const link = url.value.trim();
      const unread = link && (waiting || read !== link);
      return { title: name.value, url: link, price: price.value.trim() || (unread ? undefined : ''), currency, criteria: criteria.value, ...(details ? { details: details.value } : {}), ...(form.elements.priority ? { priority: form.elements.priority.checked } : {}) };
    },
    reset,
    show(on) {
      box.hidden = !on;
      need();
    },
    /** Reprend une demande déjà écrite, pour la modifier. */
    fill(w) {
      reset();
      criteria.value = w.criteria.join('\n');
      if (details) details.value = w.details || '';
      name.value = w.title;
      url.value = read = w.url || '';
      price.value = priceText(w.price);
      if (form.elements.priority) form.elements.priority.checked = !!w.priority;
      if (w.price != null) setCurrency(w.currency);
      need();
      box.open = true;
    },
  };
}

/** Critères affichés sous un cadeau. */
export const criteriaList = (lines, title = 'Critères importants') => (lines.length ? `<div class="criteria"><b>${esc(title)}</b><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>` : '');

/** Petite fenêtre pour écrire ses critères. done reçoit la réponse du serveur. */
export function editCriteria(personId, w, who, done) {
  const d = dialog(`<h2 class="h2">Critères importants</h2><form><p>${esc(w.title)}</p>${criteriaField(w.criteria)}<p class="hint-text">${esc(who)}</p><button class="btn btn-main">Enregistrer</button></form>`, 'Critères importants');
  const form = $('form', d);
  form.criteria.focus();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('button', form), async () => {
      const r = await api.put(`/people/${personId}/criteria/${w.id}`, { criteria: form.criteria.value });
      d.close();
      done(r);
      toast('Critères enregistrés.');
    });
  });
}

/** Petite fenêtre pour modifier toute une demande : nom, critères, lien et prix. */
export function editWish(personId, w, done) {
  const d = dialog(`<h2 class="h2">Modifier cette demande</h2><form><label class="field"><span>Cadeau</span><input name="title" maxlength="2000" required autocomplete="off"></label>${wishFields({ priority: true })}<button class="btn btn-main">Enregistrer</button></form>`, 'Modifier cette demande');
  const form = $('form', d);
  const wish = bindWish(form, 'title');
  wish.fill(w);
  form.elements.title.focus();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('button', form), async () => {
      const r = await api.patch(`/people/${personId}/wishes/${w.id}`, wish.body());
      d.close();
      done(r);
    });
  });
}

export const wishPicture = (personId, w) => (w.image ? `<img class="wish-img" src="api/people/${personId}/wishes/${w.id}/image?v=${esc(w.image)}" alt="" loading="lazy">` : '');
export const wishPrice = (w) => (w.price == null ? '' : `<span>${esc(money(w.price, w.price, w.currency))}</span>`);
export const wishLink = (w) => (w.url ? `<a class="link" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">Voir sur ${esc(w.site)}${icon('external')}</a>` : '');
