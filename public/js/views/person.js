// La fiche d'une personne : son papier, puis trois rubriques. Les cadeaux, ce qu'on sait d'elle, le partage.
import { api } from '../api.js';
import { $, nameTag, inDays } from '../ui.js';
import { paper } from '../paper.js';
import * as ideas from './tab-ideas.js';
import * as wishes from './tab-wishes.js';
import * as profile from './tab-profile.js';
import * as tastes from './tab-tastes.js';
import * as notebook from './tab-notebook.js';
import * as belongings from './tab-belongings.js';
import * as circle from './tab-circle.js';

const VIEWS = { ideas, find: ideas, wishes, profile, tastes, notebook, belongings, sizes: { mount: profile.mountSizes }, circle };
// Les pages qui s'ouvrent depuis une rubrique, avec un lien de retour.
const PARENT = { find: 'ideas', tastes: 'profile', notebook: 'profile', belongings: 'profile', sizes: 'profile' };
const SHARE = 'Partage<span class="wide"> et réglages</span>';

// Le papier se déroule à l'arrivée sur la fiche, pas à chaque changement de rubrique.
let unrolled = null;

export async function render(root, id, wanted) {
  const data = await api.get(`/people/${id}`);
  const self = data.person.as === 'self';
  const ctx = { id, p: data.person, circle: data.circle, groups: data.groups || [], canManage: data.canManage, self, page: root };
  const tabs = self ? { wishes: 'Mes envies', profile: 'Mes goûts', circle: SHARE } : { ideas: 'Cadeaux', profile: 'Ce que je sais', circle: SHARE };
  const tab = wanted?.toLowerCase();
  const current = tabs[tab] || tabs[PARENT[tab]] ? tab : Object.keys(tabs)[0];
  root.dataset.nav = self ? 'me' : 'home';

  root.innerHTML = `
    <header class="who ${unrolled === id ? '' : 'who-in'}">
      <div class="who-paper"></div>
      <div class="who-tag"></div>
    </header>
    <nav class="tabs" aria-label="Rubriques du profil">${Object.entries(tabs).map(([k, label]) => `<a href="#/p/${id}/${k}" ${k === (PARENT[current] || current) ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <section class="tab" data-tab></section>`;
  unrolled = id;

  /** Redessine l'en-tête ; appelé par les rubriques quand le profil a changé. */
  ctx.update = (p) => {
    ctx.p = p;
    $('.who-paper', root).innerHTML = paper(p, { scale: 1.15 });
    const birthday = p.birthdayIn != null ? `, anniversaire ${inDays(p.birthdayIn)}` : '';
    $('.who-tag', root).innerHTML = nameTag(p, 'h1', self ? 'Ton profil' : `${p.relationLabel}${birthday}`);
  };
  ctx.update(ctx.p);
  return VIEWS[current].mount($('[data-tab]', root), ctx, current);
}
