// Installation sur l'écran d'accueil (PWA).
import { dialog, toast } from './ui.js';

let offer = null;
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  offer = e;
});
window.addEventListener('appinstalled', () => {
  offer = null;
  toast('GiftFinder est installé.');
});
if ('serviceWorker' in navigator && window.isSecureContext) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

/** Ouvre la demande du navigateur, ou explique comment faire quand il n'en propose pas. */
export async function install() {
  if (offer) {
    const o = offer;
    offer = null;
    return o.prompt();
  }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const steps = ios
    ? ['Ouvre cette page dans Safari.', 'Touche le bouton Partager (le carré avec une flèche vers le haut).', 'Choisis «\u00a0Sur l’écran d’accueil\u00a0», puis «\u00a0Ajouter\u00a0».']
    : ['Ouvre le menu du navigateur (les trois points).', 'Choisis «\u00a0Installer l’application\u00a0» ou «\u00a0Ajouter à l’écran d’accueil\u00a0».', 'Confirme : l’icône rejoint tes applications.'];
  const note = window.isSecureContext ? '' : '<p class="notice">L’installation demande une adresse en https.</p>';
  dialog(`<h2 class="h2">Installer GiftFinder</h2><ol class="steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>${note}`, 'Installer GiftFinder');
  return undefined;
}
