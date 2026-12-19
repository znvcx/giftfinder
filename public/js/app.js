import { api } from './api.js';
import { state, isPublicPage } from './state.js';
import { esc, icon, $, $$, toastError, wordmark } from './ui.js';
import { install, isInstalled } from './pwa.js';
import * as auth from './views/auth.js';
import * as home from './views/home.js';
import * as person from './views/person.js';
import * as discover from './views/discover.js';
import * as invite from './views/invite.js';
import * as account from './views/account.js';
import * as admin from './views/admin.js';
import * as about from './views/about.js';
import * as reset from './views/reset.js';

const ID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const routes = [
  [/^#?\/?$/, home, 'home'],
  [new RegExp(`^#/p/${ID}/trier$`, 'i'), discover, ''],
  [new RegExp(`^#/p/${ID}(?:/(idees|envies|gouts|carnet|objets|cercle))?$`, 'i'), person, ''],
  [/^#\/invitation\/([\w-]{10,60})$/, invite, ''],
  [/^#\/nouveau-mot-de-passe\/([\w-]{10,60})$/, reset, ''],
  [/^#\/compte$/, account, ''],
  [/^#\/admin$/, admin, ''],
  [/^#\/a-propos$/, about, ''],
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
        <a href="#/moi" data-self>Mes envies</a>
        <details class="menu"><summary>${icon('user')}<span>${esc(me.user.name)}</span></summary>
          <div class="menu-pop">
            <a href="#/compte">${icon('gear')}Mon compte</a>
            ${me.user.role === 'admin' ? `<a href="#/admin">${icon('shield')}Administration</a>` : ''}
            <a href="#/a-propos">${icon('info')}À propos</a>
            ${isInstalled() ? '' : `<button type="button" data-install>${icon('phone')}Installer l’application</button>`}
            <button type="button" data-theme-switch>${icon('moon')}<span>${themeLabel()}</span></button>
            <button type="button" data-logout>${icon('logout')}Se déconnecter</button>
          </div>
        </details>`
            : `<a href="#/a-propos">À propos</a><a href="#/">Se connecter</a>`
        }
      </nav>
    </header>
    <main id="view" tabindex="-1"></main>
    <footer class="foot"><a href="#/a-propos">À propos</a><a href="https://github.com/znvcx/giftfinder" target="_blank" rel="noopener noreferrer">Code source</a><span>Version ${esc(state.about.version)}</span></footer>`;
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
    await api.post('/auth/logout').catch(() => {});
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

async function navigate() {
  const hash = location.hash || '#/';
  if (!state.me && !isPublicPage(hash)) return show(auth, [], hash, '');
  if (hash === '#/moi') {
    const { self } = await api.get('/home');
    return location.replace(`#/p/${self.id}/envies`);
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

export async function boot() {
  state.about = await api.get('/about');
  state.me = await api.get('/auth/me').catch((err) => {
    if (err.status === 401) return null;
    throw err;
  });
  shell();
  await navigate();
}

window.addEventListener('hashchange', () => navigate().catch(toastError));
window.addEventListener('gf:boot', () => boot().catch(toastError));
boot().catch((err) => {
  app.innerHTML = `<section class="empty"><h1 class="h1">Le serveur ne répond pas</h1><p>${esc(err.message)}</p><button class="btn btn-main">Réessayer</button></section>`;
  $('button', app).addEventListener('click', () => location.reload());
});
