// Mon compte : identité, moteur IA personnel, sécurité, données.
import { api } from '../api.js';
import { state, reboot } from '../state.js';
import { esc, $, busy, toast, dialog, agoDate, fold } from '../ui.js';
import { mountEngines } from '../engines.js';

export async function render(root) {
  const { user, ai, instance } = state.me;
  const [{ sessions }, own] = await Promise.all([api.get('/me/sessions'), instance.userKeys ? api.get('/me/engines') : null]);
  const aiLine = ai.available
    ? ai.own
      ? 'Tes demandes passent par ton propre moteur.'
      : `Tes demandes passent par le moteur de cette instance${ai.quota ? ` : ${ai.quota.used} sur ${ai.quota.limit} utilisées aujourd’hui` : ''}.`
    : ai.reason === 'own_key'
      ? 'Ton compte demande ta propre clé pour utiliser l’IA. Sans elle, les idées viennent du catalogue intégré.'
    : ai.reason === 'none'
      ? 'Aucun moteur n’est branché : les idées viennent du catalogue intégré.'
      : 'La limite de l’instance est atteinte pour le moment : les idées viennent du catalogue intégré.';

  root.innerHTML = `<div class="narrow">
    <h1 class="h1">Mon compte</h1>
    <section class="card"><h2 class="h2">Moi</h2>
      <form data-me>
        <label class="field"><span>Prénom ou surnom</span><input name="name" maxlength="40" required value="${esc(user.name)}" autocomplete="given-name"></label>
        <label class="field"><span>Devise des budgets</span><select name="currency">${state.about.currencies.map((c) => `<option ${c === user.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <p class="after">Adresse du compte : ${esc(user.email)}</p>
        <button class="btn btn-main">Enregistrer</button></form></section>
    <section class="card" id="notifications" data-mail hidden><h2 class="h2">Notifications par e-mail</h2>
      <form data-mail-form>
        <label class="field"><span>Recevoir mes rappels d’anniversaires et de fêtes par e-mail</span>
          <select name="mode">
            <option value="off">Non, jamais</option>
            <option value="instant">Oui, dès qu’un rappel est prêt</option>
            <option value="daily">Oui, un résumé par jour</option>
          </select></label>
        <p class="after" data-mail-note></p>
        <button class="btn btn-main">Enregistrer</button></form></section>
    <div class="folds">${fold('ia', 'Intelligence artificielle', ai.available ? (ai.own ? 'Ta propre clé' : 'Fournie par cette instance') : 'Aucune, catalogue intégré', `<p>${esc(aiLine)}</p>
      ${own ? '<p>Avec ta propre clé, tes demandes ne comptent pas dans la limite de l’instance. Elle est chiffrée sur le serveur.</p><div data-engines></div>' : ''}`)}
    ${fold('pw', 'Mot de passe', '', `
      <form data-pw><input type="email" value="${esc(user.email)}" autocomplete="username" hidden>
        <label class="field"><span>Mot de passe actuel</span><input name="password" type="password" required autocomplete="current-password"></label>
        <label class="field"><span>Nouveau mot de passe</span><input name="next" type="password" minlength="10" required autocomplete="new-password"></label>
        <button class="btn btn-main">Changer le mot de passe</button></form>`)}
    ${fold('devices', 'Appareils connectés', String(sessions.length), `
      <ul class="people">${sessions.map((s) => `<li><span>${esc(s.device)}${s.here ? '<small>cet appareil</small>' : `<small>vu le ${agoDate(s.usedAt)}</small>`}</span></li>`).join('')}</ul>
      ${sessions.length > 1 ? '<button type="button" class="btn" data-others>Déconnecter les autres</button>' : ''}`)}
    ${fold('data', 'Mes données', 'Télécharger ou tout supprimer', `
      <p>Tu peux télécharger tout ce que tu as écrit ici. Si tu supprimes ton compte, tes notes, tes réponses et tes idées partent avec lui ; les profils partagés restent aux autres.</p>
      <div class="row"><a class="btn" href="api/me/export" download>Télécharger mes données</a><button type="button" class="link link-danger" data-delete>Supprimer mon compte</button></div>`)}</div>
  </div>`;

  if (own) mountEngines($('[data-engines]', root), { base: '/me/engines', engines: own.engines, onChange: async () => (state.me = await api.get('/auth/me')) });
  $('[data-me]', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      state.me = await api.patch('/me', { name: f.name.value, currency: f.currency.value });
      reboot();
      toast('Enregistré.');
    });
  });
  // Notifications par e-mail : la section n'apparaît que si l'instance sait en envoyer (ou si la personne en reçoit déjà).
  const mailForm = $('[data-mail-form]', root);
  api
    .get('/me/mail')
    .then((m) => {
      if (!m.available && m.mode === 'off') return;
      $('[data-mail]', root).hidden = false;
      mailForm.mode.value = m.mode;
      $('[data-mail-note]', root).textContent = `Les messages partent à ${m.email}. La première fois, un lien de confirmation t’est envoyé. Chaque e-mail permet aussi de se désinscrire.${m.available ? '' : ' L’envoi est actuellement suspendu sur cette instance.'}`;
    })
    .catch(() => {});
  mailForm.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('button', mailForm), async () => {
      const r = await api.put('/me/mail', { mode: mailForm.mode.value });
      if (r.pending) {
        mailForm.mode.value = r.mode;
        toast(`Un e-mail de confirmation vient de partir à ${r.email}. Ouvre son lien pour activer les rappels.`);
      } else toast('Enregistré.');
    });
  });
  $('[data-pw]', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      await api.post('/me/password', { password: f.password.value, next: f.next.value });
      f.reset();
      toast('Mot de passe changé. Les autres appareils sont déconnectés.');
    });
  });
  $('[data-others]', root)?.addEventListener('click', (e) =>
    busy(e.currentTarget, async () => {
      await api.del('/me/sessions');
      toast('Les autres appareils sont déconnectés.');
      reboot();
    })
  );
  $('[data-delete]', root).addEventListener('click', () => {
    const d = dialog('<h2 class="h2">Supprimer mon compte</h2><form><p>C’est définitif. Confirme avec ton mot de passe.</p><label class="field"><span>Mot de passe</span><input name="password" type="password" required autocomplete="current-password"></label><button class="btn btn-main">Supprimer mon compte</button></form>', 'Supprimer mon compte');
    $('form', d).addEventListener('submit', (e) => {
      e.preventDefault();
      busy($('form .btn-main', d), async () => {
        await api.del('/me', { password: e.target.password.value });
        d.close();
        location.hash = '#/';
        reboot();
        toast('Ton compte est supprimé.');
      });
    });
  });
}
