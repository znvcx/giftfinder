import { api } from './api.js';
import { state, isPublicPage } from './state.js';
import { esc, icon, $, $$, confirmBox, dialog, plural, toast, toastError, wordmark } from './ui.js';
import { applyRuntimeConfig, getCfg } from './runtime-config.js';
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
import * as overview from './views/overview.js';
import * as groups from './views/groups.js';
import * as guest from './views/guest.js';
import * as wishlistPublic from './views/wishlist-public.js';
import { mountOffline } from './views/offline.js';

const ID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const routes = [
  [/^#?\/?$/, home, 'home'],
  [new RegExp(`^#/p/${ID}/sort$`, 'i'), discover, ''],
  [new RegExp(`^#/p/${ID}(?:/(ideas|wishes|tastes|notebook|belongings|circle))?$`, 'i'), person, ''],
  [/^#\/invite\/([\w-]{10,60})$/, invite, ''],
  [/^#\/reset-password\/([\w-]{10,60})$/, reset, ''],
  [/^#\/reply\/([\w-]{10,60})$/, guest, ''],
  [/^#\/wishlist\/([\w-]{10,60})$/, wishlistPublic, ''],
  [/^#\/occasions$/, board, 'occasions'],
  [/^#\/overview$/, overview, 'overview'],
  [/^#\/groups$/, groups, 'groups'],
  [/^#\/account$/, account, ''],
  [/^#\/admin(?:\/([a-z]+))?$/, admin, ''],
  [/^#\/about$/, about, ''],
  [/^#\/changelog$/, changelog, ''],
];

const app = document.getElementById('app');
let cleanup = null;
let last = '';

const themeLabel = () => (document.documentElement.dataset.theme === 'clair' ? 'Passer en sombre' : 'Passer en clair');

function footerLinks(me) {
  const showGroups = getCfg('enableGroups', true);
  const showOverview = getCfg('enableOverview', true);
  const repoUrl = String(getCfg('sourceRepoUrl', 'https://github.com/znvcx/giftfinder') || '').trim();
  const links = me
    ? [
        ['#/', 'Mes proches'],
        ['#/occasions', 'Fêtes'],
        ...(showGroups ? [['#/groups', 'Groupes']] : []),
        ...(showOverview ? [['#/overview', 'Vue d’ensemble']] : []),
        ['#/me', 'Mes envies'],
        ['#/account', 'Mon compte'],
        ...(me.user.role === 'admin' ? [['#/admin', 'Administration']] : []),
        ['#/about', 'À propos'],
      ]
    : [
        ['#/', 'Se connecter'],
        ['#/about', 'À propos'],
      ];
  return `${links.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}${repoUrl ? `<li><a href="${esc(repoUrl)}" target="_blank" rel="noopener noreferrer">Code source${icon('external')}</a></li>` : ''}`;
}

const TAB_CONTEXT = {
  ideas: ['Idées', 'Cherche des idées selon les goûts et le budget, trie-les et réserve celles que tu prépares.'],
  wishes: ['Demandes', 'Liste ce que tu aimerais recevoir. Tes proches s’en inspirent, sans voir leurs préparatifs.'],
  tastes: ['Goûts', 'Consulte et affine l’arbre des goûts qui guide les suggestions et dessine le papier cadeau.'],
  notebook: ['Carnet', 'Note au fil du temps les remarques, tailles ou envies entendues au détour d’une conversation.'],
  belongings: ['Déjà là', 'Note ce qui est déjà possédé pour éviter de le proposer ou de l’offrir à nouveau.'],
  circle: ['Partage', 'Invite d’autres proches à enrichir la fiche en secret, ou envoie un lien pour poser quelques questions sans compte.'],
};

function pageContext(hash, box) {
  if (/^#?\/?$/.test(hash)) {
    return state.me
      ? ['Mes proches', 'Retrouve tes proches, note une idée à la volée et garde un œil sur la prochaine fête.']
      : ['Connexion', 'Connecte-toi ou crée un compte pour retrouver tes fiches et préparer tes cadeaux.'];
  }
  if (/^#\/occasions$/.test(hash)) return ['Fêtes', 'Suis l’avancement de chaque cadeau, les réservations et ton budget par fête.'];
  if (/^#\/overview$/.test(hash)) return ['Vue d’ensemble', 'Retrouve en un coup d’œil les cadeaux prévus, le budget par enfant, par fête et le total général.'];
  if (/^#\/groups$/.test(hash)) return ['Groupes', 'Réunis les fiches d’une famille ou d’un groupe d’amis pour éviter les doublons.'];
  if (/^#\/p\/[^/]+\/sort$/i.test(hash)) return ['Trier des cartes', 'Réponds par oui, non ou peut-être pour préciser les goûts et voir le papier cadeau se remplir.'];
  const pm = /^#\/p\/[^/]+(?:\/(ideas|wishes|tastes|notebook|belongings|circle))?$/i.exec(hash);
  if (pm) {
    const tab = (pm[1] || $('.tabs a[aria-current="page"]', box)?.getAttribute('href')?.split('/').pop() || 'ideas').toLowerCase();
    return TAB_CONTEXT[tab] || TAB_CONTEXT.ideas;
  }
  if (/^#\/account$/.test(hash)) return ['Mon compte', 'Gère ton profil, ton moteur d’IA personnel, ton thème et tes données.'];
  if (/^#\/admin(\/|$)/.test(hash)) return ['Administration', 'Gère les comptes, les moteurs d’IA, les goûts proposés et les réglages de l’instance.'];
  if (/^#\/about$/.test(hash)) return ['À propos', 'Découvre comment fonctionne l’application, qui voit quoi et ce qui est envoyé à l’IA.'];
  if (/^#\/changelog$/.test(hash)) return ['Nouveautés', 'Consulte l’historique des évolutions de l’application, version par version.'];
  if (/^#\/invite\//.test(hash)) return ['Invitation', 'Rejoins une fiche partagée pour préparer des cadeaux à plusieurs, en secret.'];
  if (/^#\/reply\//.test(hash)) return ['Répondre sans compte', 'Partage tes goûts en quelques cartes pour aider un proche à te faire plaisir.'];
  if (/^#\/wishlist\//.test(hash)) return ['Liste partagée', 'Consulte cette liste d’envies et indique ce que tu prends pour éviter les doublons.'];
  if (/^#\/reset-password\//.test(hash)) return ['Mot de passe', 'Choisis un nouveau mot de passe pour retrouver l’accès à ton compte.'];
  return [state.about.name, 'Retiens ce que tes proches aiment et ce qu’ils ont déjà pour trouver des cadeaux qui tombent juste.'];
}

function updateFooter(hash, box) {
  const titleEl = $('[data-foot-title]');
  const descEl = $('[data-foot-desc]');
  if (!titleEl || !descEl) return;
  const [title, desc] = pageContext(hash, box);
  titleEl.textContent = `Sur cette page · ${title}`;
  descEl.textContent = desc;
}

function shell() {
  const me = state.me;
  const appName = getCfg('instanceName', state.about.name);
  const showSearch = getCfg('enableGlobalSearch', true);
  const showGroups = getCfg('enableGroups', true);
  const showOverview = getCfg('enableOverview', true);
  const showChangelog = getCfg('enableChangelog', true);
  const footDesc = getCfg('footerDescription', 'Retenir ce que tes proches aiment et ce qu’ils ont déjà, pour trouver des cadeaux qui tombent juste — à plusieurs et sans doublon.');
  const footNotice = getCfg('footerNotice', 'Logiciel libre (MIT) · Sans publicité ni traceur');
  app.innerHTML = `
    <a class="skip" href="#view">Aller au contenu</a>
    <header class="top">
      <a class="brand" href="#/" aria-label="${esc(appName)}, accueil">${wordmark(appName)}</a>
      ${
        me
          ? `<nav class="nav" aria-label="Navigation principale">
        <a href="#/" data-nav="home">Mes proches</a>
        <a href="#/occasions" data-nav="occasions">Fêtes</a>
      </nav>
      <div class="top-actions">
        ${showSearch ? `<button type="button" class="icon-btn nav-search" data-open-search aria-label="Rechercher partout (Ctrl+K)" title="Rechercher (Ctrl+K)">${icon('search')}</button>` : ''}
        <details class="menu"><summary>${icon('user')}<span>${esc(me.user.name)}</span></summary>
          <div class="menu-pop">
            ${showGroups ? `<a href="#/groups" data-nav="groups">${icon('users')}Groupes</a>` : ''}
            ${showOverview ? `<a href="#/overview" data-nav="overview">${icon('cards')}Vue d’ensemble</a>` : ''}
            <a href="#/me">${icon('heart')}Mes envies</a>
            <hr class="menu-sep">
            <a href="#/account">${icon('gear')}Mon compte</a>
            ${me.user.role === 'admin' ? `<a href="#/admin">${icon('shield')}Administration</a>` : ''}
            <a href="#/about">${icon('info')}À propos</a>
            ${isInstalled() ? '' : `<button type="button" data-install>${icon('phone')}Installer l’application</button>`}
            <button type="button" data-theme-switch>${icon('moon')}<span>${themeLabel()}</span></button>
            <button type="button" data-logout>${icon('logout')}Se déconnecter</button>
          </div>
        </details>
      </div>`
          : `<nav class="nav" aria-label="Navigation principale"><a href="#/about">À propos</a><a href="#/">Se connecter</a></nav>`
      }
    </header>
    <main id="view" tabindex="-1"></main>
    <footer class="foot">
      <div class="foot-grid">
        <div class="foot-about">
          <a class="foot-brand" href="#/" aria-label="${esc(appName)}, accueil">${wordmark(appName)}</a>
          <p>${esc(footDesc)}</p>
        </div>
        <div class="foot-page">
          <h2 class="foot-h" data-foot-title>Sur cette page</h2>
          <p data-foot-desc></p>
        </div>
        <nav class="foot-nav" aria-label="Liens du pied de page">
          <h2 class="foot-h">Liens utiles</h2>
          <ul class="foot-links">${footerLinks(me)}</ul>
        </nav>
      </div>
      <div class="foot-base">
        <span>${esc(footNotice)}</span>
        ${showChangelog ? `<a class="foot-ver" href="#/changelog">Version ${esc(state.about.version)}</a>` : `<span class="foot-ver">Version ${esc(state.about.version)}</span>`}
      </div>
    </footer>`;
  applyRuntimeConfig();
  const menu = $('.menu');
  menu?.addEventListener('click', (e) => e.target.closest('a') && (menu.open = false));
  $('[data-open-search]')?.addEventListener('click', openSearch);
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
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && state.me && getCfg('enableGlobalSearch', true)) {
    e.preventDefault();
    openSearch();
  }
});

let searchTimer = null;
function openSearch() {
  if ($('.global-search')) return;
  const d = dialog(
    `<div class="global-search"><h2 class="h2">Rechercher partout</h2>
      <div class="find">${icon('search')}<input type="search" name="q" placeholder="Un proche, une idée, une note, une taille, un objet…" autocomplete="off"></div>
      <div class="search-out" role="status"><p class="hint-text">Tape au moins 2 lettres.</p></div></div>`,
    'Rechercher partout'
  );
  const input = $('input', d);
  const out = $('.search-out', d);
  input.focus();
  input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const val = input.value.trim();
    if (val.length < 2) {
      out.innerHTML = '<p class="hint-text">Tape au moins 2 lettres.</p>';
      return;
    }
    searchTimer = setTimeout(async () => {
      try {
        const { results } = await api.get(`/search?q=${encodeURIComponent(val)}`);
        // La saisie a changé pendant l'attente : cette réponse est périmée.
        if (input.value.trim() !== val) return;
        out.innerHTML = results.length
          ? `<ul class="search-list">${results.map((r) => `<li><a href="${esc(r.href)}"><b>${esc(r.title)}</b><small>${esc(r.snippet)}</small></a></li>`).join('')}</ul>`
          : '<p class="hint-text">Aucun résultat.</p>';
      } catch (err) {
        out.innerHTML = `<p class="hint-text">${esc(err.message)}</p>`;
      }
    }, Number(getCfg('searchDebounceMs', 180)) || 180);
  });
  out.addEventListener('click', (e) => {
    if (e.target.closest('a')) d.close();
  });
}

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
  updateFooter(hash, box);
  const page = hash.split('/').slice(0, 3).join('/');
  if (page !== last) {
    window.scrollTo(0, 0);
    if (last) $('#view').focus({ preventScroll: true });
  }
  last = page;
  const h = $('h1', box);
  // L'accueil sans compte est la page que les moteurs de recherche lisent : son titre dit ce que fait l'application.
  if (!state.me && (!hash || hash === '#/')) document.title = `${state.about.name} : idées de cadeaux personnalisées`;
  else document.title = h && hash !== '#/' ? `${h.textContent.trim()}, ${state.about.name}` : state.about.name;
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
  // Si l'utilisateur n'a pas de préférence de thème enregistrée localement, on applique celle de l'instance.
  try {
    if (!localStorage.getItem('gf-theme')) {
      const defTheme = getCfg('defaultTheme', 'sombre');
      if (defTheme === 'clair' || defTheme === 'sombre') {
        document.documentElement.dataset.theme = defTheme;
        const meta = document.querySelector('meta[name=theme-color]');
        if (meta) meta.content = defTheme === 'clair' ? '#f3f2f7' : '#15121e';
      }
    }
  } catch {
    // Stockage refusé.
  }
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
(function retry() {
  setTimeout(() => sendWaiting().catch(() => {}).finally(retry), getCfg('outboxSyncIntervalSec', 30) * 1000);
})();

window.addEventListener('hashchange', () => navigate().catch(toastError));
window.addEventListener('gf:boot', () => boot().catch(toastError));
boot().catch((err) => {
  app.innerHTML = `<section class="empty"><h1 class="h1">Le serveur ne répond pas</h1><p>${esc(err.message)}</p><button class="btn btn-main">Réessayer</button></section>`;
  $('button', app).addEventListener('click', () => location.reload());
});
