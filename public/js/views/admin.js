// Administration : moteurs IA de l'instance, limites, inscriptions, comptes.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, $, busy, toast, toastError, dialog, confirmBox, copyText, appUrl, agoDate } from '../ui.js';
import { mountEngines } from '../engines.js';
import { mountTopics } from './admin-topics.js';
import { mountConfig } from './admin-config.js';

export async function render(root) {
  let data = await api.get('/admin');
  root.innerHTML = `<div class="narrow admin-wide">
    <h1 class="h1">Administration</h1>
    <section class="card"><h2 class="h2">Configuration de l’application</h2>
      <p>Pilote en direct l’apparence, les textes, les fonctionnalités, les règles IA et les performances sans redéploiement.</p>
      <div data-config></div></section>
    <section class="card"><h2 class="h2">Moteurs IA de l’instance</h2>
      <p>Ils servent à toutes les personnes qui n’ont pas leur propre clé. Ce mois-ci : ${data.month.calls} appel${data.month.calls > 1 ? 's' : ''}, environ ${data.month.cost.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} $.</p>
      <div data-engines></div></section>
    <section class="card"><h2 class="h2">Catégories et goûts</h2>
      <p>La liste proposée à tout le monde, dans « Goûts » et dans les cartes à trier.</p>
      <div data-topics></div></section>
    <section class="card"><h2 class="h2">Comptes</h2><ul class="people" data-users></ul></section>
  </div>`;
  mountEngines($('[data-engines]', root), { base: '/admin/engines', engines: data.engines, onChange: async () => (state.me = await api.get('/auth/me')) });

  mountTopics($('[data-topics]', root)).catch(toastError);
  let cleanupConfig = null;
  mountConfig($('[data-config]', root)).then((fn) => (cleanupConfig = fn)).catch(toastError);

  const list = $('[data-users]', root);
  const paint = () => {
    list.innerHTML = data.users
      .map(
        (u) => `<li data-id="${u.id}"><span>${esc(u.name)}${u.self ? ' (toi)' : ''}<small>${esc(u.email)}${u.role === 'admin' ? ', administrateur' : ''}${u.disabled ? ', suspendu' : ''}${u.lastSeenAt ? `, vu le ${agoDate(u.lastSeenAt)}` : ''}</small></span>
        ${u.self ? '' : `<span class="row row-tight"><button type="button" class="link" data-do="reset">Lien de mot de passe</button><button type="button" class="link" data-do="role">${u.role === 'admin' ? 'Retirer l’administration' : 'Nommer administrateur'}</button><button type="button" class="link" data-do="disable">${u.disabled ? 'Réactiver' : 'Suspendre'}</button><button type="button" class="link link-danger" data-do="delete">Supprimer</button></span>`}</li>`
      )
      .join('');
  };
  paint();
  const reload = async () => {
    data = await api.get('/admin');
    paint();
  };
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const u = data.users.find((x) => x.id === b.closest('[data-id]').dataset.id);
    const what = b.dataset.do;
    if (what === 'delete' && !(await confirmBox(`Supprimer le compte de ${u.name} et tout ce qu’il contient ?`, 'Supprimer'))) return;
    busy(b, async () => {
      if (what === 'reset') {
        const url = appUrl((await api.post(`/admin/users/${u.id}/reset-link`)).path);
        const d = dialog(`<h2 class="h2">Lien pour ${esc(u.name)}</h2><p>Valable 48 heures, une seule fois. Transmets-le toi-même.</p><div class="linkbox"><input readonly value="${esc(url)}" aria-label="Lien"><button type="button" class="btn btn-main btn-sm" data-copy>Copier</button></div>`, 'Lien de mot de passe');
        $('[data-copy]', d).addEventListener('click', async () => toast((await copyText(url)) ? 'Lien copié.' : 'Copie bloquée : sélectionne le lien à la main.'));
        return;
      }
      if (what === 'role') await api.patch(`/admin/users/${u.id}`, { role: u.role === 'admin' ? 'user' : 'admin' });
      if (what === 'disable') await api.patch(`/admin/users/${u.id}`, { disabled: !u.disabled });
      if (what === 'delete') await api.del(`/admin/users/${u.id}`);
      await reload();
    });
  });
  return () => cleanupConfig?.();
}
