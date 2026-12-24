// « Ce que je sais » : tout ce qui aide à bien choisir. Les goûts, les notes, ce que la personne a déjà, ses tailles et son âge.
import { api } from '../api.js';
import { esc, icon, $, busy, de, dialog, listWords, plural, toast } from '../ui.js';
import * as notebook from './tab-notebook.js';
import * as belongings from './tab-belongings.js';

const SHOWN = 14; // au-delà, la page des goûts prend le relais

export async function mount(root, ctx, wanted) {
  const { id, self } = ctx;
  const n = esc(ctx.p.name);
  root.innerHTML = `<div class="know">
      <section class="block" data-tastes aria-labelledby="k-tastes"></section>
      <section class="block" data-notes aria-labelledby="k-notes"><h2 class="h2" id="k-notes">Notes</h2>
        <p class="block-say">${self ? 'Ce que tu veux garder en tête, ou dire à tes proches.' : `Ce que tu remarques toute l’année. Chaque note complète les goûts ${esc(de(ctx.p.name))}.`}</p><div></div></section>
      <div class="know-side"><section class="block" data-owned aria-labelledby="k-owned"><h2 class="h2" id="k-owned">${self ? 'Ce que j’ai déjà' : `Ce que ${n} a déjà`}</h2>
        <p class="block-say">Ces objets ne seront jamais proposés en cadeau.</p><div></div></section>
      <section class="block" data-marks aria-labelledby="k-marks"></section></div>
    </div>`;
  const tasteBox = $('[data-tastes]', root);
  const marks = $('[data-marks]', root);

  // ---- goûts, en résumé
  function paintTastes({ tastes }) {
    const stale = tastes.filter((t) => t.stale && t.level > 0 && (self || t.source !== 'self')).length;
    const rows = [[2, 'Coups de cœur', 'love'], [1, self ? 'J’aime' : 'Aime', 'yes'], [-1, self ? 'Je n’aime pas' : 'N’aime pas', 'no']]
      .map(([level, label, kind]) => {
        const list = tastes.filter((t) => t.level === level).sort((a, b) => a.label.localeCompare(b.label, 'fr'));
        const more = list.length - SHOWN;
        return list.length
          ? `<div><dt>${label}</dt><dd class="chips">${list.slice(0, SHOWN).map((t) => `<span class="chip chip-${kind}">${esc(t.label)}</span>`).join('')}${more > 0 ? `<a href="#/p/${id}/tastes">et ${plural(more, 'autre')}</a>` : ''}</dd></div>`
          : '';
      })
      .join('');
    tasteBox.innerHTML = `<h2 class="h2" id="k-tastes">Goûts</h2>
      ${rows ? `<dl class="taste-sum">${rows}</dl>` : `<p class="block-say">${self ? 'Aucun goût noté. Trie quelques cartes : tes proches auront de meilleures idées.' : `Aucun goût noté. Trie quelques cartes : deux minutes suffisent pour de meilleures idées.`}</p>`}
      ${stale ? `<p class="notice">${plural(stale, 'goût date', 'goûts datent')} un peu. <a href="#/p/${id}/tastes">Vérifier</a></p>` : ''}
      <div class="row row-tight"><a class="btn btn-main" href="#/p/${id}/sort">${icon('cards')}Trier des cartes</a><a class="btn" href="#/p/${id}/tastes">${rows ? 'Modifier les goûts' : 'Écrire les goûts'}</a></div>`;
  }
  paintTastes(await api.get(`/people/${id}/tastes`));

  // ---- tailles et âge
  const ageHtml = (p) => {
    const a = p.age;
    if (a.exact) return `<p><b>${esc(a.label)}</b></p>`;
    return `<p>${a.known ? `<b>${esc(a.label)}</b>, estimé d’après ${a.clues.length ? esc(listWords(a.clues.slice(0, 3))) : 'ses goûts'}.` : 'Encore flou : il se précisera avec les goûts.'}</p>
      <p class="mark-do"><button type="button" class="link" data-age="-1">Plus jeune</button><button type="button" class="link" data-age="1">Plus âgé</button>${p.ageShift ? '<button type="button" class="link" data-age="0">Annuler la correction</button>' : ''}</p>`;
  };
  function paintMarks() {
    const { p } = ctx;
    const own = (p.specs || '').trim();
    const theirs = !self && (p.specsSelf || '').trim();
    marks.innerHTML = `<h2 class="h2" id="k-marks">${self ? 'Mes tailles' : 'Tailles et âge'}</h2>
      ${theirs ? `<div><h3>Donné par ${n}</h3><p class="specs">${esc(theirs)}</p></div>` : ''}
      <div>${self ? '' : '<h3>Tailles, allergies, couleurs</h3>'}${own ? `<p class="specs">${esc(own)}</p>` : `<p class="block-say">${self ? 'Pointure, vêtements, allergies : de quoi éviter les erreurs.' : 'Rien de noté.'}</p>`}
        <p class="mark-do"><button type="button" class="link" data-specs>${own ? 'Modifier' : 'Noter des tailles'}</button></p></div>
      ${self ? '' : `<div><h3>Âge</h3>${ageHtml(p)}</div>`}`;
  }
  paintMarks();

  // Une note ou un objet peut changer les goûts et les objets affichés à côté.
  let owned;
  const inner = Object.create(ctx, {
    update: {
      value: (p) => {
        ctx.update(p);
        paintMarks();
        api.get(`/people/${id}/tastes`).then((d) => root.isConnected && paintTastes(d)).catch(() => {});
        owned?.refresh().catch(() => {});
      },
    },
  });
  [, owned] = await Promise.all([notebook.mount($('[data-notes] > div', root), inner), belongings.mount($('[data-owned] > div', root), inner)]);

  marks.addEventListener('click', (e) => {
    const b = e.target.closest('[data-age]');
    if (b) {
      const step = Number(b.dataset.age);
      return busy(b, async () => {
        ctx.update((await api.patch(`/people/${id}`, { ageShift: step ? ctx.p.ageShift + step : 0 })).person);
        paintMarks();
      });
    }
    if (!e.target.closest('[data-specs]')) return undefined;
    const d = dialog(
      `<h2 class="h2">Tailles et repères</h2><form><label class="field"><span>Une information par ligne</span><textarea name="specs" rows="5" maxlength="1200" placeholder="Pointure : 42&#10;T-shirt : M&#10;Allergie : noisettes&#10;Couleurs : vert sauge, marine">${esc(ctx.p.specs || '')}</textarea></label><p class="hint-text">${self ? 'Tes proches les verront, pour éviter les erreurs de taille.' : `Seuls les proches qui complètent cette fiche les voient, jamais ${n}.`}</p><button class="btn btn-main">Enregistrer</button></form>`,
      'Tailles et repères'
    );
    $('textarea', d).focus();
    $('form', d).addEventListener('submit', (ev) => {
      ev.preventDefault();
      busy($('.btn-main', d), async () => {
        const { person } = await api.patch(`/people/${id}`, { specs: $('textarea', d).value });
        d.close();
        ctx.update(person);
        paintMarks();
        toast('Tailles et repères enregistrés.');
      });
    });
    return undefined;
  });

  // Arrivée par un lien vers les notes ou les objets : droit à la bonne section.
  const target = { notebook: '[data-notes]', belongings: '[data-owned]' }[wanted];
  if (target) ctx.page.addEventListener('gf:shown', () => setTimeout(() => $(target, root)?.scrollIntoView()), { once: true });
}
