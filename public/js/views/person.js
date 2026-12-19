// La fiche d'une personne : son papier déroulé, puis un onglet à la fois.
import { api } from '../api.js';
import { esc, icon, $, nameTag, inDays, listWords, busy, dialog, toast } from '../ui.js';
import { paper } from '../paper.js';
import * as ideas from './tab-ideas.js';
import * as wishes from './tab-wishes.js';
import * as tastes from './tab-tastes.js';
import * as notebook from './tab-notebook.js';
import * as belongings from './tab-belongings.js';
import * as circle from './tab-circle.js';

const TABS = { ideas: ['Idées', ideas], wishes: ['Demandes', wishes], tastes: ['Goûts', tastes], notebook: ['Carnet', notebook], belongings: ['Déjà là', belongings], circle: ['Partage', circle] };

const ageLine = (p) => {
  const a = p.age;
  if (a.exact) return `<div class="age"><p>Âge : <b>${esc(a.label)}</b>.</p></div>`;
  const from = a.clues.length ? `, d’après ${listWords(a.clues.slice(0, 3))}` : '';
  return `<div class="age"><p>${a.known ? `Âge estimé : <b>${esc(a.label)}</b>${esc(from)}.` : 'Âge encore flou : il se précisera avec les goûts.'}</p>
    <span class="age-fix"><button type="button" class="link" data-age="-1">Plutôt plus jeune</button><button type="button" class="link" data-age="1">Plutôt plus âgé</button>${p.ageShift ? '<button type="button" class="link" data-age="0">Annuler la correction</button>' : ''}</span></div>`;
};

const specsLine = (p, self) => {
  const own = (p.specs || '').trim();
  const fromSelf = !self && (p.specsSelf || '').trim();
  if (!own && !fromSelf) {
    return `<div class="specs-box"><button type="button" class="link" data-edit-specs>${icon('plus')}Noter des tailles & repères (pointure, vêtements, allergies…)</button></div>`;
  }
  return `<div class="specs-box">
    ${fromSelf ? `<p class="specs-text"><b>Repères donnés par ${esc(p.name)} :</b> ${esc(fromSelf).replace(/\n/g, ' · ')}</p>` : ''}
    ${own ? `<p class="specs-text"><b>${self ? 'Mes tailles & repères' : 'Tailles & repères'} :</b> ${esc(own).replace(/\n/g, ' · ')}</p>` : ''}
    <button type="button" class="link" data-edit-specs>${own ? 'Modifier les repères' : 'Ajouter mes notes'}</button>
  </div>`;
};

// Le papier se déroule à l'arrivée sur la fiche, pas à chaque changement d'onglet.
let unrolled = null;

export async function render(root, id, tab) {
  const data = await api.get(`/people/${id}`);
  const ctx = { id, p: data.person, circle: data.circle, groups: data.groups || [], canManage: data.canManage, self: data.person.as === 'self' };
  const keys = ctx.self ? ['wishes', 'tastes', 'belongings', 'notebook', 'circle'] : ['ideas', 'tastes', 'notebook', 'belongings', 'circle'];
  const label = (k) => (k === 'belongings' ? (ctx.self ? 'J’ai déjà' : 'Déjà là') : TABS[k][0]);
  const current = keys.includes(tab) ? tab : keys[0];
  const [, view] = TABS[current];

  root.innerHTML = `
    <header class="who ${unrolled === id ? '' : 'who-in'}">
      <div class="who-paper"></div>
      <div class="who-tag"></div>
    </header>
    <div class="who-bar"></div>
    <nav class="tabs" aria-label="Rubriques du profil">${keys.map((k) => `<a href="#/p/${id}/${k}" ${k === current ? 'aria-current="page"' : ''}>${label(k)}</a>`).join('')}</nav>
    <section class="tab" data-tab></section>`;
  unrolled = id;

  /** Redessine l'en-tête ; appelé par les onglets quand le profil a changé. */
  ctx.update = (p) => {
    ctx.p = p;
    $('.who-paper', root).innerHTML = paper(p, { scale: 1.15 });
    $('.who-tag', root).innerHTML = nameTag(p, 'h1', ctx.self ? 'Ton profil' : p.relationLabel);
    $('.who-bar', root).innerHTML = `
      <div class="who-facts">
        ${ctx.self ? '<p>Dis ce que tu voudrais recevoir, ce que tu aimes et ce que tu as déjà. Tes proches s’en serviront ; leurs idées et leurs notes te restent cachées.</p>' : ageLine(p)}
        ${!ctx.self && p.birthdayIn != null ? `<p>Anniversaire ${esc(inDays(p.birthdayIn))}.</p>` : ''}
        ${!ctx.self && p.claimed ? `<p>${esc(p.name)} a son compte et complète aussi ses goûts. Tes idées et tes notes lui sont cachées.</p>` : ''}
        ${specsLine(p, ctx.self)}
      </div>
      <a class="btn" href="#/p/${id}/sort">${icon('cards')}Trier des cartes</a>`;
  };
  ctx.update(ctx.p);

  $('.who-bar', root).addEventListener('click', (e) => {
    if (e.target.closest('[data-edit-specs]')) {
      const d = dialog(
        `<h2 class="h2">Tailles & repères</h2><form><label class="field"><span>Pointure, taille de vêtement, tour de doigt, allergies, régime, couleurs…</span><textarea name="specs" rows="5" maxlength="1200" placeholder="Pointure : 42&#10;T-shirt : M&#10;Allergie : noisettes&#10;Couleurs aimées : vert sauge, marine">${esc(ctx.p.specs || '')}</textarea></label><p class="hint-text">${ctx.self ? 'Visibles par tes proches pour éviter les erreurs de taille.' : `Notes visibles uniquement par les proches qui complètent cette fiche, jamais par ${esc(ctx.p.name)}.`}</p><button class="btn btn-main">Enregistrer</button></form>`,
        'Tailles & repères'
      );
      $('textarea', d).focus();
      $('form', d).addEventListener('submit', (ev) => {
        ev.preventDefault();
        busy($('button', d), async () => {
          const { person } = await api.patch(`/people/${id}`, { specs: $('textarea', d).value });
          d.close();
          ctx.update(person);
          toast('Repères enregistrés.');
        });
      });
      return;
    }
    const b = e.target.closest('[data-age]');
    if (!b) return;
    const step = Number(b.dataset.age);
    busy(b, async () => ctx.update((await api.patch(`/people/${id}`, { ageShift: step ? ctx.p.ageShift + step : 0 })).person));
  });

  root.addEventListener('gf:shown', () => {
    // Sur petit écran, l'onglet actif peut être hors champ.
    const a = $('.tabs [aria-current]', root);
    const bar = $('.tabs', root);
    bar.scrollLeft = a.offsetLeft - 16;
  });
  return view.mount($('[data-tab]', root), ctx);
}
