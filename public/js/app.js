import { api } from './api.js';
import { state, isPublicPage } from './state.js';
import { esc, icon, $, $$, confirmBox, plural, toast, toastError, wordmark } from './ui.js';
import { install, isInstalled } from './pwa.js';
import { clearDevice, flush, knownPeople, pending } from './outbox.js';
import * as auth from './views/auth.js';
import * as home from './views/home.js';
import * as person from './views/person.js';
import * as discover from './views/discover.js';
import * as invite from './views/invite.js';
import * as account from './views/account.js';
import * as admin from './views/admin.js';
import * as about from './views/about.js';
import * as changelog from './views/changelog.js';
import * as reset from './views/reset.js';
import * as board from './views/board.js';
import * as guest from './views/guest.js';
import { mountOffline } from './views/offline.js';

const ID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const routes = [
  [/^#?\/?$/, home, 'home'],
  [new RegExp(`^#/p/${ID}/sort$`, 'i'), discover, ''],
  [new RegExp(`^#/p/${ID}(?:/(ideas|wishes|tastes|notebook|belongings|circle))?$`, 'i'), person, ''],
  [/^#\/invite\/([\w-]{10,60})$/, invite, ''],
  [/^#\/reset-password\/([\w-]{10,60})$/, reset, ''],
  [/^#\/reply\/([\w-]{10,60})$/, guest, ''],
  [/^#\/occasions$/, board, 'occasions'],
  [/^#\/account$/, account, ''],
  [/^#\/admin$/, admin, ''],
  [/^#\/about$/, about, ''],
  [/^#\/changelog$/, changelog, ''],
];

const app = document.getElementById('app');
let cleanup = null;
let last = '';

const themeLabel = () => (document.documentElement.dataset.theme === 'clair' ? 'Passer en sombre' : 'Passer en clair');

function shell() {
  const me = state.me;
  app.innerHTML = `
    <a class="skip" href="#view">Aller au contenu</a>
    <header class="top">
      <a class="brand" href="#/" aria-label="${esc(state.about.name)}, accueil">${wordmark(state.about.name)}</a>
      <nav class="nav" aria-label="Navigation principale">
        ${
          me
            ? `<a href="#/" data-nav="home">Mes proches</a>
        <a href="#/occasions" data-nav="occasions">Fêtes</a>
        <a href="#/me" data-self>Mes envies</a>
        <details class="menu"><summary>${icon('user')}<span>${esc(me.user.name)}</span></summary>
          <div class="menu-pop">
            <a href="#/account">${icon('gear')}Mon compte</a>
            ${me.user.role === 'admin' ? `<a href="#/admin">${icon('shield')}Administration</a>` : ''}
            <a href="#/about">${icon('info')}À propos</a>
            ${isInstalled() ? '' : `<button type="button" data-install>${icon('phone')}Installer l’application</button>`}
            <button type="button" data-theme-switch>${icon('moon')}<span>${themeLabel()}</span></button>
            <button type="button" data-logout>${icon('logout')}Se déconnecter</button>
          </div>
        </details>`
            : `<a href="#/about">À propos</a><a href="#/">Se connecter</a>`
        }
      </nav>
    </header>
    <main id="view" tabindex="-1"></main>
    <footer class="foot"><a href="#/about">À propos</a><a href="#/changelog">Change Logs</a><a href="https://github.com/znvcx/giftfinder" target="_blank" rel="noopener noreferrer">Code source</a><a href="#/changelog">Version ${esc(state.about.version)}</a></footer>`;
  const menu = $('.menu');
  menu?.addEventListener('click', (e) => e.target.closest('a') && (menu.open = false));
  $('[data-install]')?.addEventListener('click', () => {
    menu.open = false;
    install();
  });
  $('[data-theme-switch]')?.addEventListener('click', (e) => {
    window.gfTheme();
    $('span', e.currentTarget).textContent = themeLabel();
  });
  $('[data-logout]')?.addEventListener('click', async () => {
    await flush().catch(() => {});
    const n = pending().length;
    if (n && !(await confirmBox(`${plural(n, 'ajout attend', 'ajouts attendent')} encore le réseau sur cet appareil. Se déconnecter les efface.`, 'Se déconnecter'))) return;
    await api.post('/auth/logout').catch(() => {});
    clearDevice();
    state.me = null;
    location.hash = '#/';
    boot();
  });
}
document.addEventListener('click', (e) => {
  const menu = $('.menu[open]');
  if (menu && !menu.contains(e.target)) menu.open = false;
  // Le lien d'évitement ne doit pas passer pour une page.
  if (e.target.closest?.('.skip')) {
    e.preventDefault();
    $('#view')?.focus();
  }
});
document.addEventListener('keydown', (e) => {
  const menu = $('.menu[open]');
  if (e.key === 'Escape' && menu) {
    menu.open = false;
    $('summary', menu).focus();
  }
});

const LEGACY_TABS = { idees: 'ideas', envies: 'wishes', gouts: 'tastes', carnet: 'notebook', objets: 'belongings', cercle: 'circle', trier: 'sort' };
const LEGACY_HASH = [
  [/^#\/a-propos$/, '#/about'],
  [/^#\/compte$/, '#/account'],
  [/^#\/fetes$/, '#/occasions'],
  [/^#\/invitation\/([\w-]{10,60})$/, '#/invite/$1'],
  [/^#\/nouveau-mot-de-passe\/([\w-]{10,60})$/, '#/reset-password/$1'],
  [/^#\/repondre\/([\w-]{10,60})$/, '#/reply/$1'],
  [new RegExp(`^#/p/${ID}/(idees|envies|gouts|carnet|objets|cercle|trier)$`, 'i'), (_, id, tab) => `#/p/${id}/${LEGACY_TABS[tab.toLowerCase()]}`],
];

async function navigate() {
  const hash = location.hash || '#/';
  for (const [re, to] of LEGACY_HASH) {
    if (re.test(hash)) return location.replace(hash.replace(re, to));
  }
  if (!state.me && !isPublicPage(hash)) return show(auth, [], hash, '');
  if (hash === '#/me' || hash === '#/moi') {
    const { self } = await api.get('/home');
    return location.replace(`#/p/${self.id}/wishes`);
  }
  const hit = routes.map(([re, view, nav]) => ({ m: re.exec(hash), view, nav })).find((r) => r.m);
  if (!hit) return location.replace('#/');
  return show(hit.view, hit.m.slice(1), hash, hit.nav);
}

let run = 0;
async function show(view, args, hash, nav) {
  const mine = ++run;
  if (!$('#view')) shell();
  const box = document.createElement('div');
  box.className = 'view';
  let done;
  try {
    done = await view.render(box, ...args);
  } catch (err) {
    if (err.status === 401) {
      state.me = null;
      return boot();
    }
    box.innerHTML = `<section class="empty"><h1 class="h1">${err.status === 404 ? 'Introuvable' : 'Ça n’a pas marché'}</h1><p>${esc(err.message)}</p><a class="btn btn-main" href="#/">Revenir à mes proches</a></section>`;
  }
  // Une autre page a été demandée entre-temps : celle-ci arrive trop tard.
  if (mine !== run) return done?.();
  cleanup?.();
  cleanup = typeof done === 'function' ? done : null;
  $('#view').replaceChildren(box);
  box.dispatchEvent(new CustomEvent('gf:shown'));
  $$('[data-nav]').forEach((a) => a.toggleAttribute('aria-current', a.dataset.nav === nav));
  const page = hash.split('/').slice(0, 3).join('/');
  if (page !== last) {
    window.scrollTo(0, 0);
    if (last) $('#view').focus({ preventScroll: true });
  }
  last = page;
  const h = $('h1', box);
  document.title = h && hash !== '#/' ? `${h.textContent.trim()}, ${state.about.name}` : state.about.name;
}

/** Sans réseau, mais déjà venu sur cet appareil : de quoi noter quand même. */
function offline(err) {
  const known = err.status === 0 && !/^#\/(repondre|invitation)\//.test(location.hash) && knownPeople();
  if (!known) throw err;
  state.about = { name: known.name, version: '', relations: {}, currencies: [] };
  state.me = { user: known.user, ai: { available: false }, instance: {} };
  const stop = mountOffline(app, known, async () => {
    await api.get('/about');
    stop();
    await boot();
  });
}

export async function boot() {
  try {
    await start();
  } catch (err) {
    offline(err);
  }
}

async function start() {
  state.about = await api.get('/about');
  state.me = await api.get('/auth/me').catch((err) => {
    if (err.status === 401) return null;
    throw err;
  });
  shell();
  await navigate();
  sendWaiting();
}

/** Envoie ce qui a été noté sans réseau, puis rafraîchit l'accueil s'il est à l'écran. */
async function sendWaiting() {
  if (!state.me || !state.about?.version) return;
  const n = await flush().catch(() => 0);
  if (!n) return;
  toast(`${plural(n, 'ajout noté', 'ajouts notés')} sans réseau, maintenant ${n > 1 ? 'enregistrés' : 'enregistré'}.`);
  if (!$('#jot-text')?.value) navigate().catch(toastError);
}
window.addEventListener('online', sendWaiting);
setInterval(sendWaiting, 30_000);

window.addEventListener('hashchange', () => navigate().catch(toastError));
window.addEventListener('gf:boot', () => boot().catch(toastError));
boot().catch((err) => {
  app.innerHTML = `<section class="empty"><h1 class="h1">Le serveur ne répond pas</h1><p>${esc(err.message)}</p><button class="btn btn-main">Réessayer</button></section>`;
  $('button', app).addEventListener('click', () => location.reload());
});
