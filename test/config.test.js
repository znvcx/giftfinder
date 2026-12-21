import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { validateField, validatePatch, FIELD_MAP, REDACTED_MARKER } from '../src/config/schema.js';

const PORT = 3299;
const BASE = `http://127.0.0.1:${PORT}/api`;
let dir;
let proc;

function client() {
  let cookie = '';
  const req = async (method, url, body) => {
    const headers = { 'x-giftfinder': '1' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(`${BASE}${url}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
  return {
    get: (u) => req('GET', u),
    post: (u, b) => req('POST', u, b),
    patch: (u, b) => req('PATCH', u, b),
    del: (u) => req('DELETE', u),
  };
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-cfg-test-'));
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, SECRET_FILE: path.join(dir, '.secret'), ALLOW_REGISTRATION: 'true' },
    stdio: 'ignore',
  });
  // Large : les autres fichiers de test démarrent en même temps.
  for (let i = 0; i < 200; i++) {
    try {
      const r = await fetch(`${BASE}/about`, { headers: { 'x-giftfinder': '1' } });
      if (r.ok) return;
    } catch {
      // attente démarrage
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Serveur de test introuvable');
});

after(async () => {
  if (proc) {
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill('SIGTERM');
    await Promise.race([exited, new Promise((r) => setTimeout(r, 1500))]);
  }
  if (dir) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // Sur Windows, SQLite peut relâcher son verrou légèrement après l'arrêt.
    }
  }
});

test('schéma de configuration : validation stricte des types et plages', () => {
  assert.equal(validateField(FIELD_MAP.get('accentColorDark'), '#AABBCC').value, '#aabbcc');
  assert.equal(validateField(FIELD_MAP.get('accentColorDark'), 'rouge').ok, false);
  assert.equal(validateField(FIELD_MAP.get('radiusScale'), 1.5).value, 1.5);
  assert.equal(validateField(FIELD_MAP.get('radiusScale'), 99).ok, false);
  assert.equal(validateField(FIELD_MAP.get('pricesUrl'), 'javascript:alert(1)').ok, false);
  assert.equal(validateField(FIELD_MAP.get('pricesUrl'), 'https://example.com/models').ok, true);
  assert.deepEqual(validateField(FIELD_MAP.get('allowedCurrencies'), 'eur, usd, eur').value, ['EUR', 'USD']);
  assert.equal(validateField(FIELD_MAP.get('defaultTheme'), 'neon').ok, false);

  const patchRes = validatePatch({ unknownKey: 123, accentColorDark: '#112233' }, { allowUnknown: false });
  assert.equal(patchRes.ok, false);
  assert.deepEqual(patchRes.unknown, ['unknownKey']);

  const skipSecret = validatePatch({ webhookToken: REDACTED_MARKER, compactMode: true }, { skipRedactedSecrets: true });
  assert.equal(skipSecret.ok, true);
  assert.equal('webhookToken' in skipSecret.values, false);
  assert.equal(skipSecret.values.compactMode, true);
});

test('panneau de configuration : accès admin strict, secrets masqués, audit, rollback, import/export', async () => {
  const anon = client();
  assert.equal((await anon.get('/admin/config')).status, 401);

  const admin = client();
  const r1 = await admin.post('/auth/register', { name: 'Admin', email: 'admin@example.com', password: 'correct horse battery staple' });
  assert.equal(r1.status, 201);

  const user = client();
  const r2 = await user.post('/auth/register', { name: 'User', email: 'user@example.com', password: 'correct horse battery staple' });
  assert.equal(r2.status, 201);
  assert.equal((await user.get('/admin/config')).status, 403);
  assert.equal((await user.patch('/admin/config', { compactMode: true })).status, 403);

  // Lecture initiale
  const init = await admin.get('/admin/config');
  assert.equal(init.status, 200);
  assert.ok(init.data.schema.domains.length >= 6);
  assert.equal(init.data.settings.instanceName, 'GiftFinder');
  assert.equal(init.data.secrets.fields.webhookToken.isSet, false);

  // Mise à jour multi-domaines + secret chiffré
  const upd = await admin.patch('/admin/config', {
    settings: {
      instanceName: 'CadeauLab',
      accentColorDark: '#66ccaa',
      compactMode: true,
      announcementEnabled: true,
      announcementText: 'Maintenance ce soir à 22h',
      webhookToken: 'super-secret-token-9876',
    },
  });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.settings.instanceName, 'CadeauLab');
  assert.equal(upd.data.settings.webhookToken, ''); // JAMAIS retourné en clair
  assert.equal(upd.data.secrets.fields.webhookToken.isSet, true);
  assert.equal(upd.data.secrets.fields.webhookToken.hint, '…9876');

  // Rechargement à chaud visible sur /api/about sans fuite de secret
  const about = await anon.get('/about');
  assert.equal(about.status, 200);
  assert.equal(about.data.name, 'CadeauLab');
  assert.equal(about.data.config.accentColorDark, '#66ccaa');
  assert.equal(about.data.config.compactMode, true);
  assert.equal(about.data.config.announcementText, 'Maintenance ce soir à 22h');
  assert.equal('webhookToken' in about.data.config, false);
  assert.equal(JSON.stringify(about.data).includes('super-secret-token-9876'), false);

  // Export JSON avec masquage automatique des secrets
  const exp = await admin.get('/admin/config/export');
  assert.equal(exp.status, 200);
  assert.equal(exp.data.settings.webhookToken, REDACTED_MARKER);
  assert.equal(JSON.stringify(exp.data).includes('super-secret-token-9876'), false);

  // Validation import : rejet invalide
  const badImp = await admin.post('/admin/config/import/validate', { settings: { accentColorDark: 'pas-une-couleur' } });
  assert.equal(badImp.status, 200);
  assert.equal(badImp.data.ok, false);

  // Validation + application import valide : conserve le secret existant quand masqué
  const goodImp = await admin.post('/admin/config/import', {
    settings: {
      instanceName: 'ImportName',
      webhookToken: REDACTED_MARKER,
      unknownFutureFlag: true,
    },
  });
  assert.equal(goodImp.status, 200);
  assert.equal(goodImp.data.settings.instanceName, 'ImportName');
  assert.equal(goodImp.data.secrets.fields.webhookToken.isSet, true);
  assert.equal(goodImp.data.warnings.length, 1);

  // Historique d'audit & rollback (aucun secret en clair dans l'audit)
  const hist = await admin.get('/admin/config/history');
  assert.equal(hist.status, 200);
  assert.ok(hist.data.history.length >= 2);
  assert.equal(JSON.stringify(hist.data).includes('super-secret-token-9876'), false);
  const previous = hist.data.history[1];
  const rb = await admin.post(`/admin/config/history/${previous.id}/rollback`);
  assert.equal(rb.status, 200);
  assert.equal(rb.data.settings.instanceName, 'CadeauLab');

  // Réinitialisation d'une section
  const reset = await admin.post('/admin/config/reset', { section: 'appearance' });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.settings.compactMode, false);
  assert.equal(reset.data.settings.accentColorDark, '#efbf77');

  // Suppression explicite du secret
  const delSec = await admin.del('/admin/config/secret/webhookToken');
  assert.equal(delSec.status, 200);
  assert.equal(delSec.data.secrets.fields.webhookToken.isSet, false);
});

test('réglages appliqués : liens sans compte, listes publiques, durée de session', async () => {
  const { RELATIONS } = await import('../src/services/people.js');
  assert.deepEqual(FIELD_MAP.get('defaultRelation').options.map((o) => o.value).sort(), Object.keys(RELATIONS).sort());

  const admin = client();
  const login = { email: 'admin@example.com', password: 'correct horse battery staple' };
  assert.equal((await admin.post('/auth/login', login)).status, 200);
  const { person } = (await admin.post('/people', { name: 'Zoé', relation: 'ami' })).data;
  const guest = (await admin.post(`/people/${person.id}/guest`)).data.path.split('/').pop();
  const list = (await admin.post(`/people/${person.id}/wishlist-link`)).data.path.split('/').pop();
  const anon = client();
  const seen = async () => [(await anon.get(`/guest/${guest}`)).status, (await anon.get(`/wishlist/${list}`)).status];
  assert.deepEqual(await seen(), [200, 200]);

  await admin.patch('/admin/config', { settings: { enableGuestLinks: false, enablePublicWishlists: false, sessionDays: 2 } });
  assert.deepEqual(await seen(), [403, 403], 'les liens déjà envoyés sont fermés');
  assert.equal((await admin.post(`/people/${person.id}/guest`)).status, 403);
  assert.equal((await admin.post(`/people/${person.id}/wishlist-link`)).status, 403);
  const res = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'x-giftfinder': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(login) });
  assert.match(res.headers.get('set-cookie'), /Max-Age=172800/);

  await admin.patch('/admin/config', { settings: { enableGuestLinks: true, enablePublicWishlists: true } });
  assert.deepEqual(await seen(), [200, 200], 'et remarchent une fois le module rouvert');
});
