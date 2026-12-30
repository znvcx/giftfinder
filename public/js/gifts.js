// Suivre un cadeau : sa fête, son avancement, son accueil, et le mot qui l'accompagne.
import { api } from './api.js';
import { getCfg } from './runtime-config.js';
import { esc, icon, $, busy, copyText, dialog, toast } from './ui.js';

const YEAR = /^(noel|anniversaire):(\d{4})/;
/** « Noël 2026 », « Anniversaire 2027 ». */
export const eventLabel = (event) => {
  const m = YEAR.exec(event || '');
  return m ? `${m[1] === 'noel' ? 'Noël' : 'Anniversaire'} ${m[2]}` : 'Autre occasion';
};
export const kindOf = (event) => YEAR.exec(event || '')?.[1] || 'autre';
export const STAGES = {};
export const FEEDBACK = {};
export function applyAboutMeta(about) {
  if (!about) return;
  for (const [target, src] of [[STAGES, about.stages], [FEEDBACK, about.feedback]]) {
    if (!src) continue;
    for (const k of Object.keys(target)) delete target[k];
    Object.assign(target, src);
  }
}
export const options = (rows, value) => rows.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('');

const NEXT = { chosen: ['bought', 'C’est acheté'], bought: ['wrapped', 'C’est emballé'], wrapped: ['given', 'C’est offert'] };
/** L'étape suivante d'un cadeau dont on s'occupe : son bouton, et ce qu'il enregistre. Une expérience ne s'emballe pas. */
export function nextStep(g) {
  const [to, label] = g.kind === 'experience' && g.progress === 'bought' ? NEXT.wrapped : NEXT[g.progress] || NEXT.chosen;
  return { to, label, body: to === 'given' ? { status: 'given' } : { progress: to } };
}
/** Choisi, acheté, emballé, offert : où en est ce cadeau. */
export function track(g) {
  const rows = [...Object.entries(STAGES).filter(([k]) => k !== 'wrapped' || g.kind !== 'experience' || g.progress === k), ['given', 'Offert']];
  const at = rows.findIndex(([k]) => k === g.progress);
  return `<ol class="track" aria-label="Avancement">${rows.map(([, l], n) => `<li class="${n <= at ? 'is-done' : ''}" ${n === at ? 'aria-current="step"' : ''}>${n <= at ? icon('check') : ''}${l}</li>`).join('')}</ol>`;
}

/** Petite fenêtre : fête, étape et prix payé d'un cadeau. done reçoit la réponse du serveur. */
export async function openFollow(personId, gift, focus, done) {
  const [{ person }, { customEvents, currency }] = await Promise.all([api.get(`/people/${personId}`), api.get('/board')]);
  const custom = customEvents.filter((e) => !e.person || e.person.id === personId);
  const events = [...new Set([gift.event, ...[...person.events, ...person.recent].map((e) => e.event), ...custom.map((e) => e.key), 'autre'])].filter(Boolean);
  const name = (e) => {
    const exact = custom.find((c) => c.key === e);
    if (exact) return exact.title;
    const cm = /^custom:([^:]+):(\d{4})-\d{2}-\d{2}$/.exec(e || '');
    const match = cm && custom.find((c) => c.id === cm[1]);
    return match ? `${match.title} ${cm[2]}` : eventLabel(e);
  };
  const stage = gift.status === 'given' ? 'given' : gift.progress;
  const d = dialog(
    `<h2 class="h2">Suivi du cadeau</h2><form><p>${esc(gift.title)}, pour ${esc(person.name)}</p>
      <label class="field"><span>Pour quelle fête ?</span><select name="event">${options(events.map((e) => [e, name(e)]), gift.event)}</select></label>
      <label class="field"><span>Où en est-il ?</span><select name="stage">${options([...Object.entries(STAGES), ['given', 'Offert']], stage)}</select></label>
      ${gift.shared ? '' : `<label class="field"><span>Prix payé en ${esc(currency)} (facultatif)</span><input name="paid" inputmode="decimal" maxlength="12" autocomplete="off" value="${gift.paid ?? ''}" placeholder="24,90"></label>`}
      <button class="btn btn-main">Enregistrer</button></form>`,
    'Suivi du cadeau'
  );
  const f = $('form', d);
  (f.elements[focus] || f.elements.stage).focus();
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.btn-main', f), async () => {
      const to = f.elements.stage.value;
      const r = await api.patch(`/people/${personId}/ideas/${gift.id}`, {
        ...(to === 'given' ? { status: 'given' } : { status: 'reserved', progress: to }),
        event: f.elements.event.value,
        ...(f.elements.paid ? { paid: f.elements.paid.value } : {}),
      });
      d.close();
      await done(r);
      toast('Suivi enregistré.');
    });
  });
}

/** Petite fenêtre pour fixer un budget ; vide, il est retiré. save reçoit le montant écrit. */
export function askBudget(what, value, currency, save) {
  const d = dialog(`<h2 class="h2">Budget</h2><form><label class="field"><span>${esc(what)}, en ${esc(currency)}</span><input name="amount" inputmode="decimal" maxlength="12" autocomplete="off" placeholder="Sans limite" value="${value ?? ''}"></label><p class="hint-text">Visible par toi uniquement. Laisse vide pour ne pas fixer de limite.</p><button class="btn btn-main">Enregistrer</button></form>`, 'Budget');
  const f = $('form', d);
  f.elements.amount.select();
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.btn-main', f), async () => {
      await save(f.elements.amount.value);
      d.close();
      toast('Budget enregistré.');
    });
  });
}

/** Barre de budget : dépensé, puis prévu. */
export function budgetBar(spent, planned, budget) {
  if (!budget) return '';
  const a = Math.min(100, (spent / budget) * 100);
  return `<div class="budget ${spent + planned > budget ? 'budget-over' : ''}" aria-hidden="true"><span style="width:${a}%"></span><i style="width:${Math.min(100 - a, (planned / budget) * 100)}%"></i></div>`;
}

/** Les deux vues de la page « Fêtes ». */
export const partyTabs = (at) =>
  getCfg('enableOverview', true)
    ? `<nav class="switch" aria-label="Vues de la page Fêtes">${[['occasions', 'Cadeaux'], ['overview', 'Budget']].map(([k, l]) => `<a href="#/${k}" ${k === at ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`
    : '';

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
      <label class="tick"><input type="checkbox" name="voucher" ${idea.kind === 'experience' || idea.quick ? 'checked' : ''}><span>Imprimer aussi « Bon pour »<small>Pratique quand il n’y a rien à déballer.</small></span></label>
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
