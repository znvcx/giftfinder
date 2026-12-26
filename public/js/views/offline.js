// Ouverture sans réseau : la barre de saisie suffit, le reste attend la connexion.
import { state } from '../state.js';
import { $, esc, busy } from '../ui.js';
import { mountCapture } from '../capture.js';

/** known : proches gardés sur l'appareil. retry : nouvel essai de connexion, renvoie true s'il aboutit. */
export function mountOffline(root, known, retry) {
  root.innerHTML = `<header class="top"><span class="brand"><span class="brand-name">${esc(state.about.name)}</span></span></header>
    <main id="view"><section class="now"><h1 class="h1">Pas de réseau</h1><p class="lede">Tu peux quand même noter une idée : elle partira toute seule à ton retour en ligne.</p></section>
    <div data-capture></div><p class="offline-again"><button type="button" class="btn">Réessayer</button></p></main>`;
  const bar = mountCapture($('[data-capture]', root), { people: known.people, self: known.self });
  const btn = $('.offline-again .btn', root);
  let retrying = false;
  const run = async (fn) => {
    if (retrying) return;
    retrying = true;
    try {
      await fn();
    } finally {
      retrying = false;
    }
  };
  btn.addEventListener('click', () => run(() => busy(btn, retry)));
  // Une phrase en cours d'écriture n'est jamais interrompue, et les essais automatiques restent discrets.
  const auto = () => !bar.busy() && run(() => retry().catch(() => {}));
  const timer = setInterval(auto, 20_000);
  window.addEventListener('online', auto);
  return () => {
    clearInterval(timer);
    window.removeEventListener('online', auto);
  };
}
