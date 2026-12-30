// Administration : un menu, une section à la fois. Comptes, moteurs IA, arbre des goûts et réglages de l'instance.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, icon, $, $$, busy, toast, toastError, dialog, confirmBox, copyText, appUrl, agoDate, plural } from '../ui.js';
import { mountEngines } from '../engines.js';
import { mountTopics } from './admin-topics.js';
import { mountConfig } from './admin-config.js';
import { mountTelemetryCard } from '../telemetry.js';

export async function render(root, wanted) {
  const [data, config] = await Promise.all([api.get('/admin'), api.get('/admin/config')]);
  const groups = [
    ['Gestion', [['users', 'Comptes'], ['engines', 'Moteurs IA'], ['topics', 'Catégories et goûts']]],
    ['Réglages', config.schema.domains.map((d) => [d.id, d.label])],
    ['Suivi', [['history', 'Historique et sauvegarde'], ['participation', 'Participation']]],
  ];
  const ids = groups.flatMap(([, items]) => items.map(([id]) => id));
  const isDomain = (id) => config.schema.domains.some((d) => d.id === id);
  let current = ids.includes(wanted) ? wanted : ids[0];

  const head = (title, text) => `<header class="adm-head"><div><h2 class="h2">${title}</h2><p>${text}</p></div></header>`;
  root.innerHTML = `<div class="adm">
    <h1 class="h1">Administration</h1>
    <div class="adm-side">
      <div class="find">${icon('search')}<input type="search" data-search placeholder="Chercher un réglage" aria-label="Chercher un réglage" autocomplete="off"></div>
      <label class="adm-pick"><span class="sr">Section</span><select data-pick>${groups
        .map(([label, items]) => `<optgroup label="${label}">${items.map(([id, name]) => `<option value="${id}">${esc(name)}</option>`).join('')}</optgroup>`)
        .join('')}</select></label>
      <nav class="adm-nav" aria-label="Sections de l’administration">${groups
        .map(
          ([label, items]) => `<p class="adm-nav-h">${label}</p><ul>${items
            .map(([id, name]) => `<li><a href="#/admin/${id}" data-section="${id}"><span>${esc(name)}</span><b class="adm-count" data-dirty-count="${id}" hidden></b></a></li>`)
            .join('')}</ul>`
        )
        .join('')}</nav>
    </div>
    <div class="adm-main">
      <section data-panel="users">${head('Comptes', 'Les personnes inscrites sur cette instance. Tu choisis pour chacune si elle peut utiliser les clés IA de l’instance ; sa propre clé, si elle en a une, sert toujours en premier.')}
        <ul class="adm-users" data-users></ul></section>
      <section data-panel="engines">${head(
        'Moteurs IA',
        `Ils servent à toutes les personnes qui n’ont pas leur propre clé, sauf celles à qui tu retires ce droit dans « Comptes ». Ce mois-ci : ${plural(data.month.calls, 'appel')}, environ ${data.month.cost.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} $.`
      )}<div data-engines></div></section>
      <section data-panel="topics">${head('Catégories et goûts', 'La liste proposée à tout le monde, dans « Goûts » et dans les cartes à trier.')}
        <div data-topics></div></section>
      <section data-panel="config" data-fields></section>
      <section data-panel="history">${head('Historique et sauvegarde', 'Reviens sur un changement de réglage, ou garde une copie de tous les réglages.')}
        <div data-history></div></section>
      <section data-panel="participation">${head('Participation', 'Compter les instances, pour savoir combien de personnes utilisent GiftFinder.')}
        <div data-telemetry></div></section>
      <div class="cfg-savebar" data-savebar hidden></div>
    </div>
  </div>`;

  const settings = mountConfig(root, config, { onSearch: (on) => paintSection(on) });
  mountEngines($('[data-engines]', root), { base: '/admin/engines', engines: data.engines, onChange: async () => (state.me = await api.get('/auth/me')) }).catch(toastError);
  mountTelemetryCard($('[data-telemetry]', root));
  mountUsers($('[data-users]', root), data.users);

  let topicsMounted = false;
  function paintSection(searching = false) {
    const panel = searching || isDomain(current) ? 'config' : current;
    $$('[data-panel]', root).forEach((p) => (p.hidden = p.dataset.panel !== panel));
    $$('[data-section]', root).forEach((a) => {
      if (!searching && a.dataset.section === current) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('[data-pick]', root).value = current;
    if (panel === 'topics' && !topicsMounted) {
      topicsMounted = true;
      mountTopics($('[data-topics]', root)).catch((err) => {
        topicsMounted = false;
        toastError(err);
      });
    }
  }
  function go(id) {
    current = id;
    // Sans passer par le routeur : les modifications en attente survivent au changement de section.
    history.replaceState(history.state, '', `#/admin/${id}`);
    settings.show(isDomain(id) ? id : null);
    paintSection();
    const main = $('.adm-main', root);
    if (main.getBoundingClientRect().top < 0) main.scrollIntoView();
  }

  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-section]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    go(a.dataset.section);
  });
  $('[data-pick]', root).addEventListener('change', (e) => go(e.target.value));

  settings.show(isDomain(current) ? current : null);
  paintSection();
  return settings.cleanup;
}

function mountUsers(list, users) {
  const paint = () => {
    list.innerHTML = users
      .map(
        (u) => `<li data-id="${u.id}"><div class="adm-user"><b>${esc(u.name)}${u.self ? ' (toi)' : ''}</b>${u.role === 'admin' ? '<span class="cfg-badge is-ok">Administrateur</span>' : ''}${u.disabled ? '<span class="cfg-badge is-warn">Suspendu</span>' : ''}${u.role !== 'admin' && !u.instanceKeys ? '<span class="cfg-badge">Clé personnelle seulement</span>' : ''}
          <small>${esc(u.email)}${u.lastSeenAt ? `, vu le ${agoDate(u.lastSeenAt)}` : ''}${u.ownKey ? ', a sa propre clé IA' : ''}</small></div>
        ${u.self ? '' : `<div class="adm-user-do"><button type="button" class="link" data-do="reset">Lien de mot de passe</button>${u.role === 'admin' ? '' : `<button type="button" class="link" data-do="keys">${u.instanceKeys ? 'Retirer les clés de l’instance' : 'Autoriser les clés de l’instance'}</button>`}<button type="button" class="link" data-do="role">${u.role === 'admin' ? 'Retirer l’administration' : 'Nommer administrateur'}</button><button type="button" class="link" data-do="disable">${u.disabled ? 'Réactiver' : 'Suspendre'}</button><button type="button" class="link link-danger" data-do="delete">Supprimer</button></div>`}</li>`
      )
      .join('');
  };
  paint();
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const u = users.find((x) => x.id === b.closest('[data-id]').dataset.id);
    const what = b.dataset.do;
    if (what === 'delete' && !(await confirmBox(`Supprimer le compte de ${u.name} et tout ce qu’il contient ?`, 'Supprimer'))) return;
    busy(b, async () => {
      if (what === 'reset') {
        const url = appUrl((await api.post(`/admin/users/${u.id}/reset-link`)).path);
        const d = dialog(`<h2 class="h2">Lien pour ${esc(u.name)}</h2><p>Valable 48 heures, une seule fois. Transmets-le toi-même.</p><div class="linkbox"><input readonly value="${esc(url)}" aria-label="Lien"><button type="button" class="btn btn-main btn-sm" data-copy>Copier</button></div>`, 'Lien de mot de passe');
        $('[data-copy]', d).addEventListener('click', async () => toast((await copyText(url)) ? 'Lien copié.' : 'Copie bloquée : sélectionne le lien à la main.'));
        return;
      }
      if (what === 'role') await api.patch(`/admin/users/${u.id}`, { role: u.role === 'admin' ? 'user' : 'admin' });
      if (what === 'keys') await api.patch(`/admin/users/${u.id}`, { instanceKeys: !u.instanceKeys });
      if (what === 'disable') await api.patch(`/admin/users/${u.id}`, { disabled: !u.disabled });
      if (what === 'delete') await api.del(`/admin/users/${u.id}`);
      users = (await api.get('/admin')).users;
      paint();
    });
  });
}
