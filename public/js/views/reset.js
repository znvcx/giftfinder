// Choisir un nouveau mot de passe depuis le lien transmis par un administrateur.
import { api } from '../api.js';
import { reboot } from '../state.js';
import { esc, $, busy } from '../ui.js';

export async function render(root, token) {
  const { name, email } = await api.get(`/auth/reset/${token}`);
  root.innerHTML = `<section class="narrow"><h1 class="h1">Nouveau mot de passe</h1>
    <form class="panel"><p>Bonjour ${esc(name)}. Choisis le nouveau mot de passe de ton compte ${esc(email)}.</p>
      <input type="email" name="email" value="${esc(email)}" autocomplete="username" hidden>
      <label class="field"><span>Nouveau mot de passe</span><input name="password" type="password" minlength="10" required autocomplete="new-password"><small>Dix caractères au moins.</small></label>
      <button class="btn btn-main btn-big">Enregistrer et me connecter</button></form></section>`;
  $('form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      await api.post('/auth/reset', { token, password: f.password.value });
      history.replaceState(null, '', '#/');
      reboot();
    });
  });
}
