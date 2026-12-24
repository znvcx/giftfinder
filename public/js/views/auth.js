// Connexion et inscription. Aussi montées dans la page d'invitation.
import { api } from '../api.js';
import { state, reboot } from '../state.js';
import { esc, $, busy, parcel } from '../ui.js';
import { getCfg } from '../runtime-config.js';

const SHOW = [
  { id: 'demo-a', name: 'Léa', palette: 3, motifs: { musique: 9, creation: 7, lecture: 5, sorties: 3, cuisine: 2 } },
  { id: 'demo-b', name: 'Hugo', palette: 2, motifs: { 'jeux-video': 9, jeux: 8, univers: 6, sport: 3 } },
  { id: 'demo-c', name: 'Papi', palette: 1, motifs: { nature: 9, cuisine: 4, sport: 3, lecture: 2 } },
];

/** Formulaire de compte. invite : jeton d'invitation, qui ouvre aussi les inscriptions fermées. */
export function mountAuth(box, { invite = '', start } = {}) {
  const { registration, setup } = state.about;
  const canRegister = registration || setup || invite;
  let mode = start || (setup?.firstUser || invite ? 'register' : 'login');

  const paint = () => {
    const reg = mode === 'register' && canRegister;
    box.innerHTML = `<form class="panel">
      <h2 class="h2">${reg ? 'Créer mon compte' : 'Se connecter'}</h2>
      ${reg && setup?.firstUser && !setup.codeRequired ? '<p class="notice">Premier compte de cette instance : il en sera l’administrateur.</p>' : ''}
      ${reg ? '<label class="field"><span>Prénom ou surnom</span><input name="name" maxlength="40" required autocomplete="given-name"></label>' : ''}
      <label class="field"><span>Adresse e-mail</span><input name="email" type="email" required autocomplete="email"></label>
      <label class="field"><span>Mot de passe</span><input name="password" type="password" required autocomplete="${reg ? 'new-password' : 'current-password'}" ${reg ? 'minlength="10"' : ''}>${reg ? '<small>Dix caractères au moins. Trois mots sans rapport font très bien l’affaire.</small>' : ''}</label>
      ${reg ? `<label class="field"><span>Devise des budgets</span><select name="currency">${state.about.currencies.map((c) => `<option ${c === guessCurrency() ? 'selected' : ''}>${c}</option>`).join('')}</select></label>` : ''}
      ${reg && setup?.codeRequired ? '<label class="field"><span>Code d’installation (pour l’administrateur)</span><input name="setupCode" autocomplete="off"></label>' : ''}
      ${reg && state.about.ownKeys && !setup ? '<p class="after">Ici, les fonctions IA demandent ta propre clé, à ajouter ensuite dans « Mon compte ». Sans clé, les idées viennent du catalogue intégré.</p>' : ''}
      <button class="btn btn-main btn-big">${reg ? 'Créer mon compte' : 'Se connecter'}</button>
      ${canRegister ? `<p>${reg ? 'Déjà un compte ?' : 'Pas encore de compte ?'} <button type="button" class="link" data-switch>${reg ? 'Se connecter' : 'En créer un'}</button></p>` : '<p class="after">Les inscriptions sont fermées ici : il faut une invitation.</p>'}
      ${reg ? '' : '<p class="after">Mot de passe oublié ? Demande un lien à la personne qui gère cette instance.</p>'}
    </form>`;
  };
  paint();
  box.addEventListener('click', (e) => {
    if (!e.target.closest('[data-switch]')) return;
    mode = mode === 'register' ? 'login' : 'register';
    paint();
    $('input', box).focus();
  });
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const val = (k) => f.elements[k]?.value;
    busy($('.btn-main', f), async () => {
      await api.post(`/auth/${mode}`, { name: val('name'), email: val('email'), password: val('password'), currency: val('currency'), setupCode: val('setupCode'), invite });
      reboot();
    });
  });
}

function guessCurrency() {
  const def = getCfg('defaultCurrency', '');
  if (def && state.about?.currencies?.includes(def)) return def;
  const region = (navigator.language || '').split('-')[1];
  return { CH: 'CHF', CA: 'CAD', US: 'USD', GB: 'GBP' }[region] || 'EUR';
}

export function render(root) {
  const name = getCfg('instanceName', state.about.name);
  const heroTitle = getCfg('heroTitle', 'Le bon cadeau se prépare toute l’année');
  const rawSub = getCfg('heroSubtitle', 'Note ce que tes proches aiment, achètent, évoquent en passant. Le moment venu, {name} te propose des idées qui leur ressemblent et qu’ils n’ont pas déjà.');
  const heroSub = rawSub.replaceAll('{name}', name);
  const showParcels = getCfg('showDecorativeParcels', true);
  root.innerHTML = `<section class="door">
    <div class="door-text">
      <h1 class="h-hero">${esc(heroTitle)}</h1>
      <p class="lede">${esc(heroSub)}</p>
      ${showParcels ? `<div class="door-pile" aria-hidden="true">${SHOW.map((p, i) => `<div class="parcel" style="--pw:${[230, 190, 160][i]}px;--ph:${[270, 200, 150][i]}px">${parcel(p)}</div>`).join('')}</div>` : ''}
    </div>
    <div class="door-form"></div>
  </section>`;
  mountAuth($('.door-form', root));
}
