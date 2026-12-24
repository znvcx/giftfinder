// « Ce que je sais » : un sommaire. Quatre rubriques, un aperçu de chacune, et chacune s'ouvre sur sa page.
import { api } from '../api.js';
import { esc, icon, $, busy, listWords, plural, toast, verbAnd } from '../ui.js';
import { NOTE_LABELS } from '../notes.js';

const PREVIEW = 3;
/** Les premiers, puis combien il en reste. */
const some = (labels) => `${esc(labels.slice(0, PREVIEW).join(', '))}${labels.length > PREVIEW ? ` et ${labels.length - PREVIEW} de plus` : ''}`;
/** Le haut d'une page ouverte depuis le sommaire : retour, titre, une phrase. */
export const subHead = (ctx, title, say) => `<a class="back" href="#/p/${ctx.id}/profile">${icon('back')}${ctx.self ? 'Mes goûts' : 'Ce que je sais'}</a>
    <div class="block-head"><h2 class="h2">${title}</h2><p class="block-say">${say}</p></div>`;

export async function mount(root, ctx) {
  const { id, self, p } = ctx;
  const [{ tastes }, { notes }, { belongings }] = await Promise.all(['tastes', 'notes', 'belongings'].map((x) => api.get(`/people/${id}/${x}`)));
  const byName = (level) => tastes.filter((t) => t.level === level).map((t) => t.label).sort((a, b) => a.localeCompare(b, 'fr'));
  const loves = byName(2);
  const likes = byName(1);
  const stale = tastes.filter((t) => t.stale && t.level > 0 && (self || t.source !== 'self')).length;
  const specs = [!self && p.specsSelf, p.specs].filter(Boolean).join('\n').split('\n').map((x) => x.trim()).filter(Boolean);
  const age = !self && p.age.known ? p.age.label : '';
  const card = (to, name, title, text, extra = '') => `<li><a class="topic" href="#/p/${id}/${to}">${icon(name)}<b>${title}</b><span>${text}</span>${extra ? `<small>${extra}</small>` : ''}</a></li>`;
  root.innerHTML = `
    <ul class="topics">
      ${card('tastes', 'heart', 'Goûts', loves.length + likes.length ? some([...loves, ...likes]) : 'Aucun goût noté', stale ? `${stale} à vérifier` : '')}
      ${card('notebook', 'pencil', 'Notes', notes.length ? esc(self ? notes[0].text : verbAnd(NOTE_LABELS[notes[0].kind].verb, notes[0].text).join(' ')) : 'Aucune note', notes.length > 1 ? `et ${plural(notes.length - 1, 'autre note', 'autres notes')}` : '')}
      ${card('belongings', 'check', self ? 'Ce que j’ai déjà' : 'Déjà à la maison', belongings.length ? some(belongings.map((b) => b.label)) : 'Rien de noté')}
      ${card('sizes', 'user', self ? 'Mes tailles' : 'Tailles et âge', specs.length ? some(specs) : age ? esc(age) : 'Rien de noté', specs.length && age ? esc(age) : '')}
    </ul>
    <div class="row row-tight"><a class="btn btn-main" href="#/p/${id}/sort">${icon('cards')}Trier des cartes</a><span class="block-say">Oui ou non à quelques idées, et les goûts se remplissent.</span></div>`;
}

/** Tailles, allergies, couleurs, et l'âge estimé. */
export async function mountSizes(root, ctx) {
  const { id, self } = ctx;
  const n = esc(ctx.p.name);
  const theirs = !self && (ctx.p.specsSelf || '').trim();
  root.innerHTML = `${subHead(ctx, self ? 'Mes tailles' : 'Tailles et âge', self ? 'Tes proches les voient, pour éviter les erreurs.' : `De quoi éviter les erreurs. ${n} ne voit pas ce que tu écris ici.`)}
    ${theirs ? `<section class="block"><h3>Donné par ${n}</h3><p class="specs">${esc(theirs)}</p></section>` : ''}
    <form class="block sizes"><label class="field"><span>Tailles, allergies, couleurs</span><textarea name="specs" rows="5" maxlength="1200" placeholder="Pointure : 42&#10;T-shirt : M&#10;Allergie : noisettes">${esc(ctx.p.specs || '')}</textarea></label><button class="btn btn-main">Enregistrer</button></form>
    ${self ? '' : '<section class="block" data-age-box></section>'}`;
  const ageBox = $('[data-age-box]', root);
  const paintAge = () => {
    if (!ageBox) return;
    const a = ctx.p.age;
    ageBox.innerHTML = `<h2 class="h2">Âge</h2>${
      a.exact
        ? `<p>${esc(a.label)}</p>`
        : `<p>${a.known ? `<b>${esc(a.label)}</b>, estimé d’après ${a.clues.length ? esc(listWords(a.clues.slice(0, 3))) : 'ses goûts'}.` : 'Encore flou : il se précisera avec les goûts.'}</p>
      <div class="row row-tight"><button type="button" class="btn btn-sm" data-age="-1">Plus jeune</button><button type="button" class="btn btn-sm" data-age="1">Plus âgé</button>${ctx.p.ageShift ? '<button type="button" class="link" data-age="0">Annuler la correction</button>' : ''}</div>`
    }`;
  };
  paintAge();
  $('form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('.btn', f), async () => {
      ctx.update((await api.patch(`/people/${id}`, { specs: f.elements.specs.value })).person);
      toast('Tailles enregistrées.');
    });
  });
  ageBox?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-age]');
    if (!b) return;
    const step = Number(b.dataset.age);
    busy(b, async () => {
      ctx.update((await api.patch(`/people/${id}`, { ageShift: step ? ctx.p.ageShift + step : 0 })).person);
      paintAge();
      $(`[data-age="${step}"]`, ageBox)?.focus();
    });
  });
}
