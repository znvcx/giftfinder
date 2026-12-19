// Suivre un cadeau : sa fête, son avancement, son accueil, et le mot qui l'accompagne.
import { api } from './api.js';
import { esc, icon, $, busy, copyText, dialog, toast } from './ui.js';

const YEAR = /^(noel|anniversaire):(\d{4})/;
/** « Noël 2026 », « Anniversaire 2027 ». */
export const eventLabel = (event) => {
  const m = YEAR.exec(event || '');
  return m ? `${m[1] === 'noel' ? 'Noël' : 'Anniversaire'} ${m[2]}` : 'Autre occasion';
};
export const kindOf = (event) => YEAR.exec(event || '')?.[1] || 'autre';
export const STAGES = { chosen: 'Choisi', bought: 'Acheté', wrapped: 'Emballé' };
export const FEEDBACK = { love: 'Coup de cœur', good: 'Bien', meh: 'Bof', swapped: 'Échangé' };
export const options = (rows, value) => rows.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('');

/** Réponses à « Ça lui a plu ? ». */
export const feedbackButtons = (value) =>
  Object.entries(FEEDBACK).map(([k, l]) => `<button type="button" class="btn btn-sm" data-feedback="${k}" aria-pressed="${k === value}">${l}</button>`).join('');

/** Imprime le mot sur une page à plier ou à découper. */
function printCard(text, voucher) {
  const el = document.createElement('div');
  el.className = 'print-card';
  el.innerHTML = `${voucher ? `<p class="print-for">Bon pour</p><p class="print-what">${esc(voucher)}</p>` : ''}<p class="print-text">${esc(text)}</p>`;
  document.body.append(el);
  window.addEventListener('afterprint', () => el.remove(), { once: true });
  window.print();
}

/** Petite fenêtre pour écrire le mot. done reçoit la réponse du serveur après un enregistrement. */
export function openCard(person, idea, done) {
  const d = dialog(
    `<h2 class="h2">Le mot qui va avec</h2><form><p>${esc(idea.title)}</p>
      <label class="field"><span>Ton mot pour ${esc(person.name)}</span><textarea name="card" rows="8" maxlength="2000"></textarea></label>
      <p class="hint-text" role="status" data-say></p>
      <label class="tick"><input type="checkbox" name="voucher" ${idea.kind === 'experience' || idea.quick ? 'checked' : ''}><span>Imprimer aussi « Bon pour »<small>Pratique quand il n’y a rien à déballer.</small></span></label>
      <div class="row row-tight"><button class="btn btn-main">Enregistrer</button><button type="button" class="btn" data-print>Imprimer</button><button type="button" class="btn" data-copy>${icon('copy')}Copier</button></div>
      <button type="button" class="link" data-draft>Proposer un autre brouillon</button></form>`,
    'Le mot qui va avec'
  );
  const form = $('form', d);
  const { card } = form.elements;
  const say = $('[data-say]', form);
  const draft = () =>
    busy($('[data-draft]', form), async () => {
      const was = card.value;
      say.textContent = 'Un brouillon arrive…';
      const r = await api.post(`/people/${person.id}/ideas/${idea.id}/card`).catch((err) => {
        say.textContent = '';
        throw err;
      });
      // Ce qui a été écrit pendant l'attente passe avant le brouillon.
      if (card.value === was) card.value = r.text;
      say.textContent = `C’est un brouillon${r.ai ? ' écrit par l’IA' : ''} : change ce que tu veux avant de l’utiliser.`;
    });
  if (idea.card) card.value = idea.card;
  else draft();
  card.focus();
  $('[data-draft]', form).addEventListener('click', draft);
  $('[data-copy]', form).addEventListener('click', async () => toast((await copyText(card.value)) ? 'Mot copié.' : 'La copie est bloquée par le navigateur : sélectionne le texte à la main.'));
  $('[data-print]', form).addEventListener('click', () => printCard(card.value, form.elements.voucher.checked ? idea.title : ''));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.btn-main', form), async () => {
      const r = await api.patch(`/people/${person.id}/ideas/${idea.id}`, { card: card.value });
      d.close();
      done(r);
      toast('Mot enregistré. Personne d’autre ne le voit.');
    });
  });
}
