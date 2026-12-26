import path from 'node:path';
import { readFileSync } from 'node:fs';
import express from 'express';
import { config } from './config.js';
import { db, q } from './db/index.js';
import { loadUser, requireAuth, requireAdmin, requireHeader, rateLimit } from './lib/auth.js';
import { router as authRoutes, adminExists, CURRENCIES } from './routes/auth.js';
import { router as peopleRoutes } from './routes/people.js';
import { router as guestRoutes } from './routes/guest.js';
import { router as wishlistRoutes } from './routes/wishlist.js';
import { router as meRoutes } from './routes/me.js';
import { router as adminRoutes } from './routes/admin.js';
import { router as groupsRoutes } from './routes/groups.js';
import { router as seoRoutes, renderIndex } from './routes/seo.js';
import { PUBLIC_TREE } from './data/taxonomy.js';
import { getSetting, publicConfig, getConfigVersion } from './services/settings.js';
import { RELATIONS } from './services/people.js';
import { findInvite, acceptInvite } from './services/circle.js';
import { pendingGroupInvites } from './services/groups.js';
import { mailPublicRouter, mailMeRouter, startMailScheduler } from './services/mail-notify.js';
import { refreshReminders } from './services/reminders.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  // Les liens d'invitation portent un jeton : l'adresse de la page ne part jamais vers un autre site.
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "script-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};
app.use((req, res, next) => {
  res.set(SECURITY_HEADERS);
  if (config.secureCookies || req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

const api = express.Router();
// Les photos compressées passent avec une limite dédiée avant la limite globale de 64 Ko.
api.post('/people/:id/photos', express.json({ limit: '1mb' }));
api.use(express.json({ limit: '64kb' }));
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {};
  next();
});
api.use(loadUser, requireHeader);

/** Ce que l'interface doit savoir avant même la connexion. */
api.get('/about', (_req, res) => {
  const pub = publicConfig();
  const currencies = Array.isArray(pub.allowedCurrencies) && pub.allowedCurrencies.length ? pub.allowedCurrencies : CURRENCIES;
  res.json({
    version: pkg.version,
    name: getSetting('instanceName'),
    registration: getSetting('registrationMode') !== 'closed',
    // Inscription possible, mais l'IA demandera une clé personnelle.
    ownKeys: getSetting('registrationMode') === 'own_keys',
    setup: adminExists() ? null : { codeRequired: !!config.setupCode, firstUser: !q.one('SELECT 1 FROM users LIMIT 1') },
    relations: RELATIONS,
    currencies,
    configVersion: getConfigVersion(),
    config: pub,
  });
});
api.get('/taxonomy', (_req, res) => res.json({ tree: PUBLIC_TREE }));
api.use('/auth', authRoutes);

// Une invitation se lit sans compte, pour savoir qui invite et pourquoi s'inscrire.
api.get('/invites/:token', (req, res) => {
  rateLimit(`invite-read:${req.ip}`, 60);
  const i = findInvite(req.params.token);
  res.json({ kind: i.kind, person: i.person_name, from: i.author_name, shareSelf: !!i.share_self });
});

api.use('/guest', guestRoutes);
api.use('/wishlist', wishlistRoutes);
// Liens des e-mails (confirmation, désinscription) : ouverts sans connexion.
api.use('/mail', mailPublicRouter);

api.use(requireAuth);
api.post('/invites/:token/accept', (req, res) => {
  const relation = Object.hasOwn(RELATIONS, req.body.relation) ? req.body.relation : 'autre';
  const person = acceptInvite(req.params.token, req.user, relation);
  res.json({ person, groupInvites: pendingGroupInvites(req.user).length });
});
api.use('/me/mail', mailMeRouter);
api.use('/me', meRoutes);
api.use('/admin', requireAdmin, adminRoutes);
api.use('/groups', groupsRoutes);
api.use('/', peopleRoutes);
api.use((_req, _res, next) => next(Object.assign(new Error('Route inconnue.'), { status: 404 })));

const BODY_ERRORS = { 'entity.parse.failed': 'Requête mal formée.', 'entity.too.large': 'Requête trop volumineuse.' };
api.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (!err.status) console.error('[api]', err);
  res.status(status).json({ error: !err.status ? 'Erreur interne du serveur.' : BODY_ERRORS[err.type] || err.message });
});
app.use('/api', api);

// Polices auto-hébergées (aucune requête vers un service tiers).
const F = 'node_modules/@fontsource-variable';
const FONTS = {
  'display.woff2': `${F}/anybody/files/anybody-latin-standard-normal.woff2`,
  'display-ext.woff2': `${F}/anybody/files/anybody-latin-ext-standard-normal.woff2`,
  'text.woff2': `${F}/wix-madefor-text/files/wix-madefor-text-latin-wght-normal.woff2`,
  'text-ext.woff2': `${F}/wix-madefor-text/files/wix-madefor-text-latin-ext-wght-normal.woff2`,
};
app.get('/fonts/:file', (req, res) => {
  if (!Object.hasOwn(FONTS, req.params.file)) return res.status(404).end();
  res.sendFile(path.join(config.root, FONTS[req.params.file]), { headers: { 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Type': 'font/woff2' } });
});

app.use(seoRoutes);
app.use(
  express.static(config.publicDir, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, file) => {
      if (/\.(js|css|html|webmanifest)$/.test(file)) res.set('Cache-Control', 'no-cache');
    },
  })
);
// Une adresse inconnue montre l'application, mais se déclare introuvable : sinon elle serait référencée en double.
app.get('/{*splat}', (_req, res) => res.status(404).set('Cache-Control', 'no-cache').type('html').send(renderIndex()));

const server = app.listen(config.port, config.host, () => {
  console.log(`\n  GiftFinder tourne sur http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}\n`);
  if (!adminExists()) console.log(config.setupCode ? "  Crée le premier compte avec le code d'installation pour devenir administrateur." : '  Le premier compte créé deviendra administrateur.');
});

// Envois d'e-mails et calcul des rappels en arrière-plan (seulement pour qui a demandé les e-mails).
startMailScheduler({ refresh: refreshReminders });

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    const timer = setTimeout(() => {
      console.error('[shutdown] Arrêt forcé après 5 s.');
      try {
        db.close();
      } catch {}
      process.exit(1);
    }, 5000);
    server.close(() => {
      clearTimeout(timer);
      db.close();
      process.exit(0);
    });
  });
