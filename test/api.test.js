// De bout en bout : vrai serveur, vraie base, faux moteur IA compatible OpenAI.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'giftfinder-'));
let server;
let llm;
const keys = [];
let base;
const asked = [];
let reply = () => ({});

const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

/** Un navigateur : garde son cookie, envoie l'en-tête attendu. */
function browser() {
  let cookie = '';
  const call = async (method, url, body, headers = { 'x-giftfinder': '1' }) => {
    const res = await fetch(`${base}/api${url}`, { method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: body && JSON.stringify(body) });
    const set = res.headers.getSetCookie()[0];
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const ok = (method) => async (url, body) => {
    const r = await call(method, url, body);
    assert.ok(r.status < 300, `${method} ${url} : ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  };
  return { call, get: ok('GET'), post: ok('POST'), put: ok('PUT'), patch: ok('PATCH'), del: ok('DELETE') };
}
let n = 0;
async function account(name, extra = {}) {
  const b = browser();
  await b.post('/auth/register', { name, email: `${name.toLowerCase()}${++n}@exemple.org`, password: 'un mot de passe long', ...extra });
  return b;
}
const token = (p) => p.split('/').at(-1);

let camille;
let basile;

before(async () => {
  llm = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      if (req.url.endsWith('/endpoints')) {
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify({ data: { endpoints: [{ tag: 'autre/fp8', pricing: { prompt: '0.00000001', completion: '0.00000001' } }, { tag: 'mistral/zdr', pricing: { prompt: '0.0000015', completion: '0.0000075', discount: 0 } }] } }));
      }
      if (req.url.endsWith('/models')) {
        keys.push(req.headers.authorization || '');
        res.setHeader('content-type', 'application/json');
        const or = (id, prompt, completion, open = false) => ({ id, is_open_weight: open, pricing: { prompt, completion } });
        return res.end(JSON.stringify({ data: req.url.startsWith('/prix') ? [or('anthropic/claude-opus-5.5', '0.000004', '0.00002'), or('anthropic/claude-opus-5.5:batch', '0.000002', '0.00001'), or('mistralai/mistral-nemo', '0.00000002', '0.00000003', true), or('openrouter/auto', '-1', '-1')] : [{ id: 'zeta' }, { id: 'nomic-embed-text' }, { id: 'faux' }] }));
      }
      const body = JSON.parse(raw);
      asked.push(body.messages.map((m) => m.content).join('\n'));
      const out = reply(body);
      if (out === null) return res.writeHead(500).end('{}');
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }], usage: { prompt_tokens: 100, completion_tokens: 50 } }));
    });
  });
  await listen(llm);
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((r) => probe.close(r));
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.resolve(import.meta.dirname, '../src/server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, APP_SECRET: 'x'.repeat(40), ALLOW_PRIVATE_URLS: 'true', SETUP_CODE: '', PRICES_URL: `http://127.0.0.1:${llm.address().port}/prix/models`, BASE_PATH: '/', SECURE_COOKIES: 'false', ALLOW_REGISTRATION: 'true' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${base}/api/about`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  camille = await account('Camille');
});

after(async () => {
  llm.close();
  llm.closeAllConnections();
  const gone = new Promise((r) => server.once('exit', r));
  server.kill();
  await gone;
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('le premier compte administre, les suivants non', async () => {
  assert.equal((await camille.get('/auth/me')).user.role, 'admin');
  basile = await account('Basile');
  const b = basile;
  assert.equal((await b.get('/auth/me')).user.role, 'user');
  assert.equal((await b.call('GET', '/admin')).status, 403);
});

test('sans session ni en-tête attendu, rien ne passe', async () => {
  assert.equal((await browser().call('GET', '/home')).status, 401);
  assert.equal((await camille.call('POST', '/people', { name: 'X' }, {})).status, 403);
});

test('un profil n’est visible que de ceux qui le partagent', async () => {
  const { person } = await camille.post('/people', { name: 'Secret', relation: 'ami' });
  const other = basile;
  for (const [m, u] of [['GET', ''], ['GET', '/ideas'], ['GET', '/notes'], ['GET', '/tastes'], ['PATCH', ''], ['DELETE', '']]) {
    assert.equal((await other.call(m, `/people/${person.id}${u}`, m === 'PATCH' ? { name: 'Y' } : undefined)).status, 404, `${m} ${u}`);
  }
});

test('la personne concernée ne voit jamais ce que ses proches préparent', async () => {
  const { person } = await camille.post('/people', { name: 'Léa', relation: 'conjoint' });
  const u = `/people/${person.id}`;
  await camille.put(`${u}/tastes`, { topic: 'poterie', level: 2 });
  await camille.post(`${u}/tastes/custom`, { parent: 'poterie', label: 'Raku confidentiel' });
  await camille.post(`${u}/notes`, { kind: 'talked', text: 'un voyage surprise au Japon' });
  await camille.post(`${u}/belongings`, { label: 'Tour de potier cachée' });
  await camille.post(`${u}/ideas/own`, { title: 'Bague fiançailles' });
  await camille.post(`${u}/ideas`, { occasion: 'Noël' });

  const lea = await account('Léa');
  const mine = (await lea.get('/home')).self.id;
  await lea.put(`/people/${mine}/tastes`, { topic: 'trail', level: 1 });

  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  // Camille ne peut pas se servir de son propre lien.
  assert.equal((await camille.call('POST', `/invites/${token(link)}/accept`, {})).status, 409);
  assert.equal((await lea.post(`/invites/${token(link)}/accept`, {})).person, person.id);

  const seen = [await lea.get('/home'), await lea.get(u), await lea.get(`${u}/tastes`), await lea.get(`${u}/notes`), await lea.get(`${u}/belongings`), await lea.get(`${u}/cards`), await lea.get(`${u}/invites`), await lea.get('/me/export')];
  const text = JSON.stringify(seen);
  for (const secret of ['Raku', 'surprise', 'potier', 'Bague', 'ageShift', '"kept"', '"reserved"']) assert.ok(!text.includes(secret), `${secret} a fuité`);
  assert.deepEqual(seen[2].tastes.map((t) => t.id), ['trail'], 'seulement ses propres goûts');
  assert.equal((await lea.call('GET', `${u}/ideas`)).status, 403);
  assert.equal((await lea.call('POST', `${u}/ideas`, {})).status, 403);

  // Les deux profils sont réunis, et ce que Léa dit arrive chez Camille.
  const t = (await camille.get(`${u}/tastes`)).tastes;
  assert.equal(t.find((x) => x.id === 'trail').source, 'self');
  assert.ok(t.some((x) => x.id === 'poterie'));
  // La parole de Léa l'emporte.
  await lea.put(`${u}/tastes`, { topic: 'poterie', level: -1 });
  assert.equal((await camille.get(`${u}/tastes`)).tastes.find((x) => x.id === 'poterie').level, -1);

  // Un lien « proche » ne la laisse pas passer de l'autre côté.
  const { path: side } = await camille.post(`${u}/invites`, { kind: 'contribute' });
  assert.equal((await lea.call('POST', `/invites/${token(side)}/accept`, { relation: 'ami' })).status, 409);
  // Et le lien déjà utilisé ne marche plus.
  assert.equal((await browser().call('GET', `/invites/${token(link)}`)).status, 404);
});

test('cadeaux demandés : en tête pour les proches, sans rien révéler à la personne', async () => {
  const { person } = await camille.post('/people', { name: 'Tom', relation: 'enfant' });
  const u = `/people/${person.id}`;
  const heard = await camille.post(`${u}/wishes`, { title: 'Jeu Zelda' });
  assert.deepEqual([heard.person.wishes, heard.person.kept], [1, 0]);
  assert.equal((await camille.call('POST', `${u}/wishes`, { title: 'jeu zelda' })).status, 409);

  const tom = await account('Tom');
  const before = (await tom.get('/home')).self;
  assert.equal(before.followed, false);
  await tom.post(`/people/${before.id}/wishes`, { title: 'Vélo bleu' });
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await tom.post(`/invites/${token(link)}/accept`, {});
  const mine = async () => (await tom.get(`${u}/wishes`)).wishes.map((w) => w.title);
  assert.deepEqual(await mine(), ['Vélo bleu'], 'la demande entendue par un proche reste cachée');
  assert.equal((await tom.get('/home')).self.followed, true);

  const list = async () => (await camille.get(`${u}/ideas`)).ideas;
  const velo = (await list()).find((i) => i.title === 'Vélo bleu');
  assert.equal(velo.wished, 'self');
  assert.equal((await camille.call('PATCH', `${u}/ideas/${velo.id}`, { status: 'dismissed' })).status, 400);
  await camille.patch(`${u}/ideas/${velo.id}`, { status: 'reserved' });
  // Tom redit ce que Camille avait noté et réservé : accepté sans un mot de plus, et sans doublon chez elle.
  await camille.patch(`${u}/ideas/${heard.ideas[0].id}`, { status: 'reserved' });
  await tom.post(`${u}/wishes`, { title: 'Jeu Zelda' });
  assert.equal((await list()).filter((i) => i.title === 'Jeu Zelda').length, 1);
  const seen = JSON.stringify([await tom.get('/home'), await tom.get(u), await tom.get(`${u}/wishes`), await tom.get('/me/export')]);
  for (const s of ['reserved', 'holder', 'Camille s']) assert.ok(!seen.includes(s), `${s} a fuité`);
  assert.ok(seen.includes('Vélo bleu'));
  assert.equal((await tom.call('GET', `${u}/ideas`)).status, 403);

  // Retirée par Tom : Camille, qui s'en occupe, en est avertie ; elle disparaît si elle y renonce.
  await tom.del(`${u}/wishes/${velo.id}`);
  assert.ok(!(await mine()).includes('Vélo bleu'));
  assert.equal((await list()).find((i) => i.id === velo.id).withdrawn, true);
  await camille.patch(`${u}/ideas/${velo.id}`, { status: 'kept' });
  assert.ok(!(await list()).some((i) => i.id === velo.id));
  // « Je l'ai » : la demande devient un objet possédé.
  await tom.del(`${u}/wishes/${heard.ideas[0].id}`, { have: true });
  assert.ok((await tom.get(`${u}/belongings`)).belongings.some((b) => b.label === 'Jeu Zelda'));
});

test('demande précise : lien et prix gardés même si la page est illisible', async () => {
  const { person } = await camille.post('/people', { name: 'Rose', relation: 'ami' });
  const u = `/people/${person.id}`;
  const url = `http://127.0.0.1:${llm.address().port}/objet`;
  assert.equal((await camille.call('POST', '/links/read', { url })).status, 502, 'le réseau local ne se lit pas');
  assert.equal((await camille.call('POST', '/links/read', { url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await camille.call('POST', `${u}/wishes`, { title: 'Théière', price: 'cher' })).status, 400);
  assert.equal((await camille.call('POST', `${u}/wishes`, { title: '', url })).status, 400);
  const one = async () => (await camille.get(`${u}/ideas`)).ideas[0];
  await camille.post(`${u}/wishes`, { title: 'Théière' });
  assert.deepEqual([(await one()).url, (await one()).priceMax], [null, null], 'une idée vague suffit');
  // La redire avec un lien et un prix la précise, sans doublon.
  const r = await camille.post(`${u}/wishes`, { title: 'théière', url, price: '24,90', currency: 'CHF' });
  assert.equal(r.ideas.length, 1);
  const i = await one();
  assert.deepEqual([i.url, i.site, i.priceMin, i.priceMax, i.currency, i.image], [url, '127.0.0.1', 24.9, 24.9, 'CHF', null]);
  assert.equal((await camille.call('GET', `${u}/wishes/${i.id}/image`)).status, 404);
});

test('demande modifiée : nom, critères, lien et prix, sans toucher à ce qu’un proche a noté', async () => {
  const { person } = await camille.post('/people', { name: 'Lou', relation: 'ami' });
  const u = `/people/${person.id}`;
  const site = `http://127.0.0.1:${llm.address().port}`;
  await camille.post(`${u}/wishes`, { title: 'Bouilloire', url: `${site}/secret`, price: '30' });
  const lou = basile;
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await lou.post(`/invites/${token(link)}/accept`, {});
  const { wishes } = await lou.post(`${u}/wishes`, { title: 'Bouilloire' });
  const { id } = wishes.find((w) => w.title === 'Bouilloire');
  const edit = async (body) => (await lou.patch(`${u}/wishes/${id}`, body)).wishes.find((w) => w.id === id);
  const seen = async () => (await camille.get(`${u}/ideas`)).ideas.find((i) => i.id === id);

  assert.deepEqual(await edit({ title: 'Bouilloire en verre', criteria: '1 litre', url: '', price: '' }), { id, title: 'Bouilloire en verre', criteria: ['1 litre'] });
  assert.deepEqual([(await seen()).title, (await seen()).url], ['Bouilloire en verre', `${site}/secret`], 'le lien du proche reste');
  const full = await edit({ title: 'Bouilloire en verre', criteria: '', url: `${site}/lou`, price: '45', currency: 'CHF' });
  assert.deepEqual([full.url, full.price, full.currency, full.criteria], [`${site}/lou`, 45, 'CHF', []]);
  assert.deepEqual([(await edit({ title: 'Bouilloire en verre', url: `${site}/lou`, price: '' })).price, (await seen()).url], [null, `${site}/lou`], 'le prix s’efface seul');
  assert.equal((await edit({ title: 'Bouilloire en verre', url: '', price: '' })).url, undefined);

  await lou.post(`${u}/wishes`, { title: 'Tasse' });
  const refused = async (who, body) => (await who.call('PATCH', `${u}/wishes/${id}`, body)).status;
  assert.deepEqual([await refused(lou, { title: 'tasse' }), await refused(lou, { title: ' ' }), await refused(camille, { title: 'Autre' })], [409, 400, 404]);
});

test('critères : chacun les siens, ceux des proches restent cachés', async () => {
  const { person } = await camille.post('/people', { name: 'Yann', relation: 'conjoint' });
  const u = `/people/${person.id}`;
  const list = async () => (await camille.get(`${u}/ideas`)).ideas;
  const of = async (title) => (await list()).find((i) => i.title === title);
  await camille.post(`${u}/ideas/own`, { title: 'Lampe de bureau', criteria: '- lumière chaude\n\n• Lumière chaude\nvariateur' });
  assert.deepEqual((await of('Lampe de bureau')).criteria, ['lumière chaude', 'variateur']);
  await camille.post(`${u}/wishes`, { title: 'Chaise', criteria: 'secret : gris comme le bureau' });

  const yann = basile;
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await yann.post(`/invites/${token(link)}/accept`, {});
  const mine = async () => (await yann.get(`${u}/wishes`)).wishes.find((w) => w.title === 'Chaise');
  await yann.post(`${u}/wishes`, { title: 'Chaise', criteria: 'accoudoirs réglables' });
  // La redire avec un autre critère le joint aux premiers.
  await yann.post(`${u}/wishes`, { title: 'chaise', criteria: 'dossier haut' });
  assert.deepEqual((await mine()).criteria, ['accoudoirs réglables', 'dossier haut']);
  const chaise = await of('Chaise');
  assert.deepEqual([chaise.criteriaSelf, chaise.criteria], [['accoudoirs réglables', 'dossier haut'], ['secret : gris comme le bureau']]);

  // Un proche complète la demande sans toucher à ce que la personne a écrit, ni le lui montrer.
  await camille.put(`${u}/criteria/${chaise.id}`, { criteria: 'secret : 60 cm' });
  assert.equal((await camille.call('POST', `${u}/wishes`, { title: 'Chaise' })).status, 409);
  await camille.post(`${u}/wishes`, { title: 'Chaise', criteria: 'secret : noir' });
  assert.deepEqual((await of('Chaise')).criteria, ['secret : 60 cm', 'secret : noir']);
  const seen = JSON.stringify([await yann.get('/home'), await yann.get(`${u}/wishes`), await yann.get('/me/export')]);
  assert.ok(seen.includes('dossier haut') && !seen.includes('secret'), 'les critères d’un proche ont fuité');
  assert.equal((await yann.call('PUT', `${u}/criteria/${(await of('Lampe de bureau')).id}`, { criteria: 'x' })).status, 404);
  await yann.put(`${u}/criteria/${chaise.id}`, { criteria: '' });
  assert.deepEqual([(await mine()).criteria, (await of('Chaise')).criteria.length], [[], 2]);
});

test('à plusieurs : idées partagées, réservation exclusive, départ', async () => {
  const { person } = await camille.post('/people', { name: 'Papi', relation: 'grand-parent' });
  const u = `/people/${person.id}`;
  const sis = await account('Inès');
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'contribute' });
  await sis.post(`/invites/${token(link)}/accept`, { relation: 'grand-parent' });
  const [idea] = (await camille.post(`${u}/ideas/own`, { title: 'Sécateur japonais' })).ideas;
  await sis.patch(`${u}/ideas/${idea.id}`, { status: 'reserved' });
  const seen = (await camille.get(`${u}/ideas`)).ideas[0];
  assert.deepEqual([seen.status, seen.holder, seen.mine], ['reserved', 'Inès', false]);
  assert.equal((await camille.call('PATCH', `${u}/ideas/${idea.id}`, { status: 'given' })).status, 409);
  await sis.del(u);
  assert.equal((await camille.get(`${u}/ideas`)).ideas[0].status, 'kept');
  assert.equal((await sis.call('GET', u)).status, 404);
});

test('centres d’intérêt écrits à la main, dès la création ou plus tard', async () => {
  const { person } = await camille.post('/people', { name: 'Maud', relation: 'conjoint', interests: [{ label: 'parfum', level: 2 }, { label: 'Apiculture' }, { label: '' }] });
  assert.equal(person.likes, 2);
  const u = `/people/${person.id}`;
  const t = (await camille.get(`${u}/tastes`)).tastes;
  assert.equal(t.find((x) => x.id === 'parfums').level, 2, '« parfum » est rangé avec les parfums');
  assert.equal(t.find((x) => x.label === 'Apiculture').root, 'autres');
  const more = await camille.post(`${u}/tastes/quick`, { label: 'yoga, parfum Chanel, Apiculture' });
  assert.equal(more.added.length, 3);
  assert.equal(more.person.likes, 4, 'pas de doublon');
  assert.equal(more.tastes.find((x) => x.label === 'Parfum Chanel').parent, 'parfums');
  assert.equal(more.tastes.find((x) => x.id === 'parfums').level, 2, 'un coup de cœur le reste');
  assert.equal((await camille.call('POST', `${u}/tastes/quick`, { label: ' ' })).status, 400);
  assert.ok((await camille.post(`${u}/ideas`, {})).found > 0);
});

test('goûts : renommer, changer de catégorie, supprimer', async () => {
  const { person } = await camille.post('/people', { name: 'Elsa', relation: 'ami', interests: [{ label: 'Apiculture', level: 2 }] });
  const u = `/people/${person.id}`;
  const list = async (who = camille) => (await who.get(`${u}/tastes`)).tastes.map((t) => [t.label, t.parent, t.level]);
  const edit = (topic, parent, label) => camille.patch(`${u}/tastes`, { topic, parent, label });
  const own = (await camille.get(`${u}/tastes`)).tastes[0].id;

  assert.equal((await edit(own, 'jardinage', 'Les abeilles')).id, own);
  assert.deepEqual(await list(), [['Les abeilles', 'jardinage', 2]], 'le niveau reste');

  // Un goût de l'arbre devient une précision, et le redevient si son nom existe à cet endroit.
  await camille.put(`${u}/tastes`, { topic: 'poterie', level: -1 });
  const home = (await import('../src/data/taxonomy.js')).TOPICS.get('poterie').parent;
  assert.equal((await edit('poterie', home, 'Poterie')).id, 'poterie', 'rien à changer');
  const raku = await edit('poterie', 'poterie', 'Raku');
  assert.deepEqual((await list()).find(([l]) => l === 'Raku'), ['Raku', 'poterie', -1]);
  assert.equal((await edit(raku.id, home, 'poterie')).id, 'poterie');
  assert.equal((await list()).length, 2, 'pas de doublon');

  const refused = async (body, who = camille) => (await who.call('PATCH', `${u}/tastes`, body)).status;
  assert.equal(await refused({ topic: own, parent: 'inventé', label: 'Abeilles' }), 400);
  assert.equal(await refused({ topic: own, parent: 'jardinage', label: ' ' }), 400);
  assert.equal(await refused({ topic: 'trail', parent: 'sport', label: 'Trail' }), 404, 'pas encore noté');

  // Chacun ne modifie que ce qui vient de son côté.
  const elsa = basile;
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await elsa.post(`/invites/${token(link)}/accept`, {});
  assert.equal(await refused({ topic: own, parent: 'jardinage', label: 'Vu' }, elsa), 404);
  const said = (await elsa.post(`${u}/tastes/custom`, { parent: 'poterie', label: 'Grès' })).tastes[0].id;
  assert.equal(await refused({ topic: said, parent: 'poterie', label: 'Autre' }), 404);

  await camille.put(`${u}/tastes`, { topic: own, level: null });
  assert.ok(!(await list()).some(([l]) => l === 'Les abeilles'));
});

test('cartes : répondre fait avancer, annuler rend la question', async () => {
  const { person } = await camille.post('/people', { name: 'Hugo', relation: 'enfant' });
  const u = `/people/${person.id}`;
  const { cards } = await camille.get(`${u}/cards`);
  assert.ok(cards.length >= 4);
  const c = cards.find((x) => x.type === 'topic');
  assert.equal((await camille.post(`${u}/cards`, { key: c.key, answer: 'love' })).person.likes, 1);
  assert.ok(!(await camille.get(`${u}/cards`)).cards.some((x) => x.key === c.key));
  assert.equal((await camille.del(`${u}/cards`, { key: c.key })).person.likes, 0);
});

test('cartes : les six réponses valent partout, « ça dépend » fait préciser la branche', async () => {
  const { person } = await camille.post('/people', { name: 'Mia', relation: 'ami' });
  const u = `/people/${person.id}`;
  const { CATALOGUE } = await import('../src/data/catalogue.js');
  const { TOPICS } = await import('../src/data/taxonomy.js');
  const item = `i:${CATALOGUE[0].id}`;
  for (const key of ['t:lecture', item]) {
    for (const answer of ['no', 'skip', 'depends', 'yes', 'love', 'have']) await camille.post(`${u}/cards`, { key, answer });
    assert.equal((await camille.call('POST', `${u}/cards`, { key, answer: 'constructor' })).status, 400);
    await camille.del(`${u}/cards`, { key });
  }
  assert.equal((await camille.get(u)).person.likes, 0);

  // « Ça dépend » n'ajoute pas la branche aux goûts, mais ses détails arrivent en premier.
  assert.equal((await camille.post(`${u}/cards`, { key: 't:musique', answer: 'depends' })).person.likes, 0);
  const { cards } = await camille.get(`${u}/cards`);
  assert.ok(!cards.some((c) => c.key === 't:musique'));
  assert.ok(cards.some((c) => c.type === 'topic' && TOPICS.get(c.key.slice(2)).parent === 'musique'));
  const wants = async () => (await camille.get(`${u}/tastes`)).wants.map((w) => w.label);
  assert.deepEqual(await wants(), ['Musique (ça dépend)']);
  // Un niveau choisi ensuite dans « Goûts » remplace la réponse.
  await camille.put(`${u}/tastes`, { topic: 'musique', level: 2 });
  assert.deepEqual(await wants(), []);
  await camille.post(`${u}/cards`, { key: item, answer: 'love' });
  assert.deepEqual(await wants(), [CATALOGUE[0].title]);
});

test('carnet : un achat devient un objet possédé, jamais reproposé', async () => {
  const { person } = await camille.post('/people', { name: 'Noé', relation: 'ami' });
  const u = `/people/${person.id}`;
  for (const t of ['poterie', 'vinyles', 'trail']) await camille.put(`${u}/tastes`, { topic: t, level: 2 });
  const first = (await camille.post(`${u}/ideas`, {})).ideas;
  const { note } = await camille.post(`${u}/notes`, { kind: 'bought', text: 'une platine vinyle' });
  assert.deepEqual((await camille.get(`${u}/belongings`)).belongings.map((b) => b.label), ['Platine vinyle']);
  assert.equal(note.learned[0].type, 'own');
  await camille.patch(`${u}/ideas/${first[0].id}`, { status: 'owned' });
  const again = (await camille.post(`${u}/ideas`, {})).ideas.filter((i) => i.status === 'new').map((i) => i.title);
  assert.ok(again.length);
  for (const i of first) assert.ok(!again.includes(i.title), `${i.title} revient`);
});

test('moteurs : la liste des modèles et les tarifs viennent des API', async () => {
  const baseUrl = `http://127.0.0.1:${llm.address().port}/v1`;
  const { models } = await camille.post('/admin/engines/models', { provider: 'openai_compatible', baseUrl, apiKey: 'cle-secrete-1' });
  assert.deepEqual(models.map((m) => m.id), ['faux', 'zeta'], 'sans les modèles de vecteurs');
  assert.ok(keys.includes('Bearer cle-secrete-1'));
  assert.ok(keys.includes(''), 'le catalogue des prix est lu sans clé');
  assert.equal((await camille.call('POST', '/admin/engines/models', { provider: 'anthropic' })).status, 400);

  const opus = await camille.post('/me/engines', { provider: 'anthropic', model: 'claude-opus-5-5', apiKey: 'cle-bidon' });
  assert.deepEqual(opus.price, { input: 4, output: 20, source: 'openrouter' });
  const nemo = await camille.post('/me/engines', { provider: 'mistral', model: 'mistral-nemo', apiKey: 'cle-bidon' });
  assert.equal(nemo.price, null, 'poids ouverts : le prix d’un autre hébergeur ne vaut pas');
  const own = await camille.post('/me/engines', { provider: 'openai_compatible', model: 'faux', baseUrl, apiKey: 'cle-secrete-2' });
  await camille.post('/me/engines/models', { provider: 'openai_compatible', baseUrl, engine: own.id });
  assert.equal(keys.at(-1), 'Bearer cle-secrete-2', 'la clé enregistrée sert à relire la liste');
  await camille.post('/me/engines/models', { provider: 'openai_compatible', baseUrl: baseUrl.replace('/v1', '/ailleurs'), engine: own.id });
  assert.equal(keys.at(-1), '', 'mais elle ne part pas vers une autre adresse');
  const sam = await camille.call('POST', '/admin/engines/models', { provider: 'openai_compatible', baseUrl, engine: own.id });
  assert.equal(sam.status, 404, 'ni pour un autre propriétaire');
  for (const x of [opus, nemo, own]) await camille.del(`/me/engines/${x.id}`);
});

test('avec une IA : anonymat, doublons retirés, panne, quota', async () => {
  await camille.post('/admin/engines', { provider: 'openai_compatible', model: 'faux', baseUrl: `http://127.0.0.1:${llm.address().port}/v1` });
  const sam = await account('Sam');
  assert.equal((await sam.get('/auth/me')).ai.available, true);
  const { person } = await sam.post('/people', { name: 'Zoé Martin', relation: 'ami' });
  const u = `/people/${person.id}`;
  await sam.post(`${u}/belongings`, { label: 'Ukulélé' });

  reply = () => ({ topics: [{ id: 'poterie', level: 2 }, { id: 'inventé', level: 1 }], details: [{ parent: 'poterie', label: 'Raku', level: 1 }], owned: [] });
  const { note } = await sam.post(`${u}/notes`, { kind: 'talked', text: 'Zoé rêve de cuire du raku' });
  const read = await sam.post(`${u}/notes/${note.id}/learn`);
  assert.deepEqual(read.note.learned.map((l) => l.label).sort(), ['Poterie', 'Raku']);

  const idea = (title, priceMin = 20, priceMax = 40) => ({ title, why: 'Parce que.', basedOn: ['Poterie'], priceMin, priceMax, kind: 'objet', search: title });
  reply = () => ({ ideas: [idea('Ukulélé pour débuter'), idea('Kit de cuisson raku'), idea('Four de potier', 900, 1500)] });
  const r = await sam.post(`${u}/ideas`, { occasion: 'Fête de Zoé', max: 50, wish: 'Martin aime le bleu' });
  assert.equal(r.notice, null);
  assert.deepEqual(r.ideas.map((i) => i.title), ['Kit de cuisson raku']);
  assert.ok(asked.length >= 2);
  for (const p of asked) assert.ok(!/zoé|martin/i.test(p), 'le prénom est parti chez l’IA');
  assert.ok(asked.at(-1).includes('Ukulélé'), 'l’IA sait ce qui est déjà là');

  reply = () => null;
  const down = await sam.post(`${u}/ideas`, {});
  assert.equal(down.notice, 'error');
  assert.ok(down.found > 0, 'le catalogue prend le relais');

  await camille.patch('/admin/settings', { dailyQuota: 1 });
  assert.equal((await sam.post(`${u}/ideas`, {})).notice, 'quota');
  // Les clés ne ressortent jamais.
  assert.ok(!JSON.stringify(await camille.get('/admin')).includes('api_key'));
});

test('indices : demandes, objets et intérêts enrichissent le profil, chacun de son côté', async () => {
  await camille.patch('/admin/settings', { dailyQuota: 50 });
  const { person } = await camille.post('/people', { name: 'Milo', relation: 'enfant', interests: [{ label: 'Speedcubing', level: 1 }] });
  const u = `/people/${person.id}`;
  const labels = async (who) => (await who.get(`${u}/tastes`)).tastes.map((t) => t.label).sort();
  await camille.put(`${u}/tastes`, { topic: 'poterie', level: -1 });

  // Sans attendre l'IA : les mots courants sont reconnus.
  const r = await camille.post(`${u}/wishes`, { title: 'Le jeu Zelda de Milo' });
  assert.deepEqual(r.learned.map((l) => l.label), ['Nintendo']);
  await camille.post(`${u}/belongings`, { label: 'Four de potier' });

  reply = () => null;
  assert.equal((await camille.call('POST', `${u}/learn`)).status, 502);
  const before = asked.length;
  reply = () => ({
    items: [{ n: 1, kind: 'experience', parent: '' }, { n: 3, kind: 'objet', parent: 'puzzles' }, { n: 99, kind: 'objet', parent: 'x' }],
    topics: [{ id: 'nintendo', level: 1 }, { id: 'echecs', level: 1 }, { id: 'poterie', level: 2 }, { id: 'inventé', level: 1 }],
    details: [{ parent: 'nintendo', label: 'Zelda', level: 1 }, { parent: 'poterie', label: 'Raku', level: 1 }],
  });
  // Deux demandes simultanées : un seul appel, les indices ne sont lus qu'une fois.
  const [a, b] = await Promise.all([camille.post(`${u}/learn`), camille.post(`${u}/learn`)]);
  assert.equal(asked.length, before + 1);
  const prompt = asked.at(-1);
  for (const x of ['Zelda', 'Four de potier', 'Speedcubing']) assert.ok(prompt.includes(x), `${x} n’a pas été lu`);
  assert.ok(!/milo/i.test(prompt), 'le prénom est parti chez l’IA');
  assert.deepEqual([...a.learned, ...b.learned].map((l) => l.label), ['Échecs', 'Zelda'], 'ni le déjà connu, ni ce qui a été refusé');
  const { tastes } = await camille.get(`${u}/tastes`);
  assert.equal(tastes.find((t) => t.id === 'poterie').level, -1);
  assert.equal(tastes.find((t) => t.label === 'Speedcubing').parent, 'puzzles', 'rangé dans sa branche');
  assert.equal((await camille.get(`${u}/ideas`)).ideas[0].kind, 'experience');

  // Milo relie son compte : il ne voit rien de ce qui a été déduit pour lui, et nourrit son propre côté.
  const milo = basile;
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await milo.post(`/invites/${token(link)}/accept`, {});
  const own = await labels(milo);
  for (const x of ['Nintendo', 'Zelda', 'Échecs', 'Speedcubing']) assert.ok(!own.includes(x), `${x} a fuité`);
  reply = () => ({ items: [], topics: [{ id: 'echecs', level: 1 }], details: [] });
  await milo.post(`${u}/wishes`, { title: 'Jeu Zelda' });
  const said = await milo.post(`${u}/learn`);
  assert.ok(!asked.at(-1).includes('Four de potier'), 'il ne lit pas les ajouts des proches');
  assert.deepEqual(said.learned.map((l) => l.label), ['Échecs']);
  assert.equal((await camille.get(`${u}/tastes`)).tastes.find((t) => t.id === 'echecs').source, 'self');
});

test('cartes d’objets : un « oui » enrichit les goûts, l’annuler les retire', async () => {
  const { person } = await camille.post('/people', { name: 'Ada', relation: 'ami' });
  const u = `/people/${person.id}`;
  for (const t of ['poterie', 'vinyles', 'trail', 'cinema']) await camille.call('PUT', `${u}/tastes`, { topic: t, level: 1 });
  const { CATALOGUE } = await import('../src/data/catalogue.js');
  const item = CATALOGUE.find((i) => i.topics.length > 1 && !i.adult && i.topics.every((t) => !['poterie', 'vinyles', 'trail', 'cinema'].includes(t)));
  const before = (await camille.get(u)).person.likes;
  assert.equal((await camille.post(`${u}/cards`, { key: `i:${item.id}`, answer: 'want' })).person.likes, before + new Set(item.topics).size);
  assert.equal((await camille.post(`${u}/cards`, { key: `i:${item.id}`, answer: 'no' })).person.likes, before);
  await camille.post(`${u}/cards`, { key: `i:${item.id}`, answer: 'have' });
  assert.equal((await camille.del(`${u}/cards`, { key: `i:${item.id}` })).person.likes, before);
});

test('administration : l’arbre des goûts se modifie sans rien perdre des profils', async () => {
  const at = async (id) => {
    const walk = (list, parent) => list.flatMap((n) => [{ ...n, parent }, ...walk(n.children, n.id)]);
    return walk((await camille.get('/taxonomy')).tree, null).find((n) => n.id === id);
  };
  assert.equal((await basile.call('POST', '/admin/topics', { label: 'Intrus' })).status, 403);
  const { person } = await camille.post('/people', { name: 'Otto', relation: 'ami' });
  const u = `/people/${person.id}`;
  const noted = async () => (await camille.get(`${u}/tastes`)).tastes.map((t) => [t.label, t.parent, t.level]).sort();

  // Ajouter une famille, puis un goût dedans : aussitôt reconnu et utilisable.
  const family = (await camille.post('/admin/topics', { label: 'Constructor' })).id;
  const bees = (await camille.post('/admin/topics', { label: 'Ruches et abeilles', parent: family })).id;
  assert.equal((await camille.call('POST', '/admin/topics', { label: 'ruches et Abeilles', parent: family })).status, 409);
  assert.deepEqual((await camille.post(`${u}/tastes/quick`, { label: 'ruches' })).added, [bees]);
  assert.ok((await camille.get(`${u}/cards`)).cards.length);
  const wine = (await camille.post('/admin/topics', { label: 'Vin orange', parent: 'vin' })).id;
  assert.equal((await at(wine)).adult, true, 'réservé aux adultes comme sa catégorie');

  // Renommer et déplacer gardent les goûts notés.
  await camille.patch(`/admin/topics/${bees}`, { label: 'Apiculture', parent: 'jardinage' });
  assert.deepEqual(await noted(), [['Apiculture', 'jardinage', 1]]);
  assert.equal((await camille.call('PATCH', '/admin/topics/jardinage', { label: 'Jardinage', parent: bees })).status, 400, 'pas dans elle-même');
  for (const [m, body] of [['DELETE'], ['PATCH', { label: 'Autres', parent: 'sport' }]]) assert.equal((await camille.call(m, '/admin/topics/autres', body)).status, 400);

  // Supprimer une branche : les goûts notés remontent, précisions comprises, et le reste de l'application suit.
  await camille.put(`${u}/tastes`, { topic: 'poterie', level: 2 });
  await camille.post(`${u}/tastes/custom`, { parent: 'poterie', label: 'Raku' });
  const { parent: home, label } = await at('poterie');
  const { removed } = await camille.del('/admin/topics/poterie');
  assert.deepEqual(removed.map((r) => r.id), ['poterie']);
  assert.equal(await at('poterie'), undefined);
  assert.deepEqual(await noted(), [['Apiculture', 'jardinage', 1], [label, home, 2], ['Raku', home, 1]]);
  await camille.del('/admin/topics/sport');
  assert.equal(await at('trail'), undefined);
  assert.ok((await camille.get(`${u}/cards`)).cards.length);
  await camille.post(`${u}/notes`, { kind: 'likes', text: 'le foot et le judo' });
  assert.ok((await camille.post(`${u}/ideas`, {})).found > 0);

  // Rétablir un goût rétablit les catégories qui le contiennent.
  await camille.post('/admin/topics/trail/restore');
  assert.equal((await at('trail')).label, 'Trail');
  await camille.post('/admin/topics/poterie/restore');
  assert.equal((await at('poterie')).parent, home);
  // Et ce qu'il contenait.
  await camille.del('/admin/topics/musique');
  const back = await camille.post('/admin/topics/musique/restore');
  assert.ok((await at('vinyles')) && !back.removed.some((r) => r.id === 'vinyles'));
});

test('inscriptions fermées : une invitation suffit', async () => {
  const { person } = await camille.post('/people', { name: 'Tata', relation: 'famille' });
  const { path: link } = await camille.post(`/people/${person.id}/invites`, { kind: 'claim' });
  await camille.patch('/admin/settings', { allowRegistration: false });
  const refused = await browser().call('POST', '/auth/register', { name: 'Intrus', email: 'i@exemple.org', password: 'un mot de passe long' });
  assert.equal(refused.status, 403);
  const tata = await account('Tata', { invite: token(link) });
  await tata.post(`/invites/${token(link)}/accept`, {});
  assert.equal((await tata.get('/home')).self.id, person.id);
  await camille.patch('/admin/settings', { allowRegistration: true });
});

test('supprimer son compte laisse les profils partagés aux autres', async () => {
  const a = await account('Alex');
  const b = camille;
  const { person } = await a.post('/people', { name: 'Mamie', relation: 'grand-parent' });
  const { path: link } = await a.post(`/people/${person.id}/invites`, { kind: 'contribute' });
  await b.post(`/invites/${token(link)}/accept`, { relation: 'grand-parent' });
  assert.equal((await a.call('DELETE', '/me', { password: 'faux' })).status >= 400, true);
  await a.del('/me', { password: 'un mot de passe long' });
  const d = await b.get(`/people/${person.id}`);
  assert.deepEqual([d.circle.length, d.canManage], [1, true]);
});

test('les fichiers de l’interface et les polices sont servis', async () => {
  for (const f of ['/', '/css/app.css', '/js/app.js', '/fonts/display.woff2', '/fonts/text.woff2', '/fonts/display-ext.woff2', '/fonts/text-ext.woff2', '/favicon.svg', '/manifest.webmanifest', '/sw.js', '/js/theme.js', '/icons/icon-192.png', '/icons/maskable-512.png']) {
    assert.equal((await fetch(base + f)).status, 200, f);
  }
});
