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
  // Une adresse par compte : les inscriptions sont limitées par adresse.
  const r = await b.call('POST', '/auth/register', { name, email: `${name.toLowerCase()}${++n}@exemple.org`, password: 'un mot de passe long', ...extra }, { 'x-giftfinder': '1', 'x-forwarded-for': `10.0.0.${n}` });
  assert.equal(r.status < 300, true, JSON.stringify(r.data));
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
  await camille.put(`${u}/tastes`, { topic: 'pottery', level: 2 });
  await camille.post(`${u}/tastes/custom`, { parent: 'pottery', label: 'Raku confidentiel' });
  await camille.post(`${u}/notes`, { kind: 'talked', text: 'un voyage surprise au Japon' });
  await camille.post(`${u}/belongings`, { label: 'Tour de potier cachée' });
  await camille.post(`${u}/ideas/own`, { title: 'Bague fiançailles' });
  await camille.post(`${u}/ideas`, { occasion: 'Noël' });

  const lea = await account('Léa');
  const mine = (await lea.get('/home')).self.id;
  await lea.put(`/people/${mine}/tastes`, { topic: 'trail-running', level: 1 });

  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  // Camille ne peut pas se servir de son propre lien.
  assert.equal((await camille.call('POST', `/invites/${token(link)}/accept`, {})).status, 409);
  assert.equal((await lea.post(`/invites/${token(link)}/accept`, {})).person, person.id);

  const seen = [await lea.get('/home'), await lea.get(u), await lea.get(`${u}/tastes`), await lea.get(`${u}/notes`), await lea.get(`${u}/belongings`), await lea.get(`${u}/cards`), await lea.get(`${u}/invites`), await lea.get('/me/export')];
  const text = JSON.stringify(seen);
  for (const secret of ['Raku', 'surprise', 'potier', 'Bague', 'ageShift', '"kept"', '"reserved"']) assert.ok(!text.includes(secret), `${secret} a fuité`);
  assert.deepEqual(seen[2].tastes.map((t) => t.id), ['trail-running'], 'seulement ses propres goûts');
  assert.equal((await lea.call('GET', `${u}/ideas`)).status, 403);
  assert.equal((await lea.call('POST', `${u}/ideas`, {})).status, 403);

  // Les deux profils sont réunis, et ce que Léa dit arrive chez Camille.
  const t = (await camille.get(`${u}/tastes`)).tastes;
  assert.equal(t.find((x) => x.id === 'trail-running').source, 'self');
  assert.ok(t.some((x) => x.id === 'pottery'));
  // La parole de Léa l'emporte.
  await lea.put(`${u}/tastes`, { topic: 'pottery', level: -1 });
  assert.equal((await camille.get(`${u}/tastes`)).tastes.find((x) => x.id === 'pottery').level, -1);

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
  assert.equal((await camille.call('POST', `${u}/wishes`, { title: url })).status, 400, 'une URL dans le titre n’est jamais ajoutée telle quelle');
  const one = async () => (await camille.get(`${u}/ideas`)).ideas[0];
  await camille.post(`${u}/wishes`, { title: 'Théière' });
  assert.deepEqual([(await one()).url, (await one()).priceMax], [null, null], 'une idée vague suffit');
  // La redire avec un lien, un prix et une description la précise, sans doublon.
  const r = await camille.post(`${u}/wishes`, { title: 'théière', url, price: '24,90', currency: 'CHF', details: 'Modèle bleu en fonte' });
  assert.equal(r.ideas.length, 1);
  const i = await one();
  assert.deepEqual([i.url, i.site, i.priceMin, i.priceMax, i.currency, i.details, i.image], [url, '127.0.0.1', 24.9, 24.9, 'CHF', 'Modèle bleu en fonte', null]);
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

  assert.deepEqual(await edit({ title: 'Bouilloire en verre', criteria: '1 litre', url: '', price: '' }), { id, title: 'Bouilloire en verre', priority: false, criteria: ['1 litre'] });
  assert.deepEqual([(await seen()).title, (await seen()).url], ['Bouilloire en verre', `${site}/secret`], 'le lien du proche reste');
  const full = await edit({ title: 'Bouilloire en verre', criteria: '', url: `${site}/lou`, price: '45', currency: 'CHF', details: 'Bec verseur fin' });
  assert.deepEqual([full.url, full.price, full.currency, full.details, full.criteria], [`${site}/lou`, 45, 'CHF', 'Bec verseur fin', []]);
  assert.deepEqual([(await edit({ title: 'Bouilloire en verre', url: `${site}/lou`, price: '', details: '' })).price, (await seen()).details, (await seen()).url], [null, null, `${site}/lou`], 'le prix et la description s’effacent sans toucher au lien');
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
  assert.equal(t.find((x) => x.id === 'perfumes').level, 2, '« parfum » est rangé avec les parfums');
  assert.equal(t.find((x) => x.label === 'Apiculture').root, 'other');
  const more = await camille.post(`${u}/tastes/quick`, { label: 'yoga, parfum Chanel, Apiculture' });
  assert.equal(more.added.length, 3);
  assert.equal(more.person.likes, 4, 'pas de doublon');
  assert.equal(more.tastes.find((x) => x.label === 'Parfum Chanel').parent, 'perfumes');
  assert.equal(more.tastes.find((x) => x.id === 'perfumes').level, 2, 'un coup de cœur le reste');
  assert.equal((await camille.call('POST', `${u}/tastes/quick`, { label: ' ' })).status, 400);
  assert.ok((await camille.post(`${u}/ideas`, {})).found > 0);
});

test('goûts : renommer, changer de catégorie, supprimer', async () => {
  const { person } = await camille.post('/people', { name: 'Elsa', relation: 'ami', interests: [{ label: 'Apiculture', level: 2 }] });
  const u = `/people/${person.id}`;
  const list = async (who = camille) => (await who.get(`${u}/tastes`)).tastes.map((t) => [t.label, t.parent, t.level]);
  const edit = (topic, parent, label) => camille.patch(`${u}/tastes`, { topic, parent, label });
  const own = (await camille.get(`${u}/tastes`)).tastes[0].id;

  assert.equal((await edit(own, 'gardening', 'Les abeilles')).id, own);
  assert.deepEqual(await list(), [['Les abeilles', 'gardening', 2]], 'le niveau reste');

  // Un goût de l'arbre devient une précision, et le redevient si son nom existe à cet endroit.
  await camille.put(`${u}/tastes`, { topic: 'pottery', level: -1 });
  const home = (await import('../src/data/taxonomy.js')).TOPICS.get('pottery').parent;
  assert.equal((await edit('pottery', home, 'Poterie')).id, 'pottery', 'rien à changer');
  const raku = await edit('pottery', 'pottery', 'Raku');
  assert.deepEqual((await list()).find(([l]) => l === 'Raku'), ['Raku', 'pottery', -1]);
  assert.equal((await edit(raku.id, home, 'Poterie')).id, 'pottery');
  assert.equal((await list()).length, 2, 'pas de doublon');

  const refused = async (body, who = camille) => (await who.call('PATCH', `${u}/tastes`, body)).status;
  assert.equal(await refused({ topic: own, parent: 'inventé', label: 'Abeilles' }), 400);
  assert.equal(await refused({ topic: own, parent: 'gardening', label: ' ' }), 400);
  assert.equal(await refused({ topic: 'trail-running', parent: 'sports', label: 'Trail' }), 404, 'pas encore noté');

  // Chacun ne modifie que ce qui vient de son côté.
  const elsa = basile;
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await elsa.post(`/invites/${token(link)}/accept`, {});
  assert.equal(await refused({ topic: own, parent: 'gardening', label: 'Vu' }, elsa), 404);
  const said = (await elsa.post(`${u}/tastes/custom`, { parent: 'pottery', label: 'Grès' })).tastes[0].id;
  assert.equal(await refused({ topic: said, parent: 'pottery', label: 'Autre' }), 404);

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
  for (const key of ['t:reading', item]) {
    for (const answer of ['no', 'skip', 'depends', 'yes', 'love', 'have']) await camille.post(`${u}/cards`, { key, answer });
    assert.equal((await camille.call('POST', `${u}/cards`, { key, answer: 'constructor' })).status, 400);
    await camille.del(`${u}/cards`, { key });
  }
  assert.equal((await camille.get(u)).person.likes, 0);

  // « Ça dépend » n'ajoute pas la branche aux goûts, mais ses détails arrivent en premier.
  assert.equal((await camille.post(`${u}/cards`, { key: 't:music', answer: 'depends' })).person.likes, 0);
  const { cards } = await camille.get(`${u}/cards`);
  assert.ok(!cards.some((c) => c.key === 't:music'));
  assert.ok(cards.some((c) => c.type === 'topic' && TOPICS.get(c.key.slice(2)).parent === 'music'));
  const wants = async () => (await camille.get(`${u}/tastes`)).wants.map((w) => w.label);
  assert.deepEqual(await wants(), ['Musique (ça dépend)']);
  // Un niveau choisi ensuite dans « Goûts » remplace la réponse.
  await camille.put(`${u}/tastes`, { topic: 'music', level: 2 });
  assert.deepEqual(await wants(), []);
  await camille.post(`${u}/cards`, { key: item, answer: 'love' });
  assert.deepEqual(await wants(), [CATALOGUE[0].title]);
});

test('carnet : un achat devient un objet possédé, jamais reproposé', async () => {
  const { person } = await camille.post('/people', { name: 'Noé', relation: 'ami' });
  const u = `/people/${person.id}`;
  for (const t of ['pottery', 'vinyl-records', 'trail-running']) await camille.put(`${u}/tastes`, { topic: t, level: 2 });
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

  reply = () => ({ topics: [{ id: 'pottery', level: 2 }, { id: 'inventé', level: 1 }], details: [{ parent: 'pottery', label: 'Raku', level: 1 }], owned: [] });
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
  await camille.put(`${u}/tastes`, { topic: 'pottery', level: -1 });

  // Sans attendre l'IA : les mots courants sont reconnus.
  const r = await camille.post(`${u}/wishes`, { title: 'Le jeu Zelda de Milo' });
  assert.deepEqual(r.learned.map((l) => l.label), ['Nintendo']);
  await camille.post(`${u}/belongings`, { label: 'Four de potier' });

  reply = () => null;
  assert.equal((await camille.call('POST', `${u}/learn`)).status, 502);
  const before = asked.length;
  reply = () => ({
    items: [{ n: 1, kind: 'experience', parent: '' }, { n: 3, kind: 'objet', parent: 'puzzles' }, { n: 99, kind: 'objet', parent: 'x' }],
    topics: [{ id: 'nintendo', level: 1 }, { id: 'chess', level: 1 }, { id: 'pottery', level: 2 }, { id: 'inventé', level: 1 }],
    details: [{ parent: 'nintendo', label: 'Zelda', level: 1 }, { parent: 'pottery', label: 'Raku', level: 1 }],
  });
  // Deux demandes simultanées : un seul appel, les indices ne sont lus qu'une fois.
  const [a, b] = await Promise.all([camille.post(`${u}/learn`), camille.post(`${u}/learn`)]);
  assert.equal(asked.length, before + 1);
  const prompt = asked.at(-1);
  for (const x of ['Zelda', 'Four de potier', 'Speedcubing']) assert.ok(prompt.includes(x), `${x} n’a pas été lu`);
  assert.ok(!/milo/i.test(prompt), 'le prénom est parti chez l’IA');
  assert.deepEqual([...a.learned, ...b.learned].map((l) => l.label), ['Échecs', 'Zelda'], 'ni le déjà connu, ni ce qui a été refusé');
  const { tastes } = await camille.get(`${u}/tastes`);
  assert.equal(tastes.find((t) => t.id === 'pottery').level, -1);
  assert.equal(tastes.find((t) => t.label === 'Speedcubing').parent, 'puzzles', 'rangé dans sa branche');
  assert.equal((await camille.get(`${u}/ideas`)).ideas[0].kind, 'experience');

  // Milo relie son compte : il ne voit rien de ce qui a été déduit pour lui, et nourrit son propre côté.
  const milo = basile;
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await milo.post(`/invites/${token(link)}/accept`, {});
  const own = await labels(milo);
  for (const x of ['Nintendo', 'Zelda', 'Échecs', 'Speedcubing']) assert.ok(!own.includes(x), `${x} a fuité`);
  reply = () => ({ items: [], topics: [{ id: 'chess', level: 1 }], details: [] });
  await milo.post(`${u}/wishes`, { title: 'Jeu Zelda' });
  const said = await milo.post(`${u}/learn`);
  assert.ok(!asked.at(-1).includes('Four de potier'), 'il ne lit pas les ajouts des proches');
  assert.deepEqual(said.learned.map((l) => l.label), ['Échecs']);
  assert.equal((await camille.get(`${u}/tastes`)).tastes.find((t) => t.id === 'chess').source, 'self');
});

test('cartes d’objets : un « oui » enrichit les goûts, l’annuler les retire', async () => {
  const { person } = await camille.post('/people', { name: 'Ada', relation: 'ami' });
  const u = `/people/${person.id}`;
  for (const t of ['pottery', 'vinyl-records', 'trail-running', 'cinema']) await camille.call('PUT', `${u}/tastes`, { topic: t, level: 1 });
  const { CATALOGUE } = await import('../src/data/catalogue.js');
  const item = CATALOGUE.find((i) => i.topics.length > 1 && !i.adult && i.topics.every((t) => !['pottery', 'vinyl-records', 'trail-running', 'cinema'].includes(t)));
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
  const wine = (await camille.post('/admin/topics', { label: 'Vin orange', parent: 'wine' })).id;
  assert.equal((await at(wine)).adult, true, 'réservé aux adultes comme sa catégorie');

  // Renommer et déplacer gardent les goûts notés.
  await camille.patch(`/admin/topics/${bees}`, { label: 'Apiculture', parent: 'gardening' });
  assert.deepEqual(await noted(), [['Apiculture', 'gardening', 1]]);
  assert.equal((await camille.call('PATCH', '/admin/topics/gardening', { label: 'Jardinage', parent: bees })).status, 400, 'pas dans elle-même');
  for (const [m, body] of [['DELETE'], ['PATCH', { label: 'Autres', parent: 'sports' }]]) assert.equal((await camille.call(m, '/admin/topics/other', body)).status, 400);

  // Supprimer une branche : les goûts notés remontent, précisions comprises, et le reste de l'application suit.
  await camille.put(`${u}/tastes`, { topic: 'pottery', level: 2 });
  await camille.post(`${u}/tastes/custom`, { parent: 'pottery', label: 'Raku' });
  const { parent: home, label } = await at('pottery');
  const { removed } = await camille.del('/admin/topics/pottery');
  assert.deepEqual(removed.map((r) => r.id), ['pottery']);
  assert.equal(await at('pottery'), undefined);
  assert.deepEqual(await noted(), [['Apiculture', 'gardening', 1], [label, home, 2], ['Raku', home, 1]]);
  await camille.del('/admin/topics/sports');
  assert.equal(await at('trail-running'), undefined);
  assert.ok((await camille.get(`${u}/cards`)).cards.length);
  await camille.post(`${u}/notes`, { kind: 'likes', text: 'le foot et le judo' });
  assert.ok((await camille.post(`${u}/ideas`, {})).found > 0);

  // Rétablir un goût rétablit les catégories qui le contiennent.
  await camille.post('/admin/topics/trail-running/restore');
  assert.equal((await at('trail-running')).label, 'Trail');
  await camille.post('/admin/topics/pottery/restore');
  assert.equal((await at('pottery')).parent, home);
  // Et ce qu'il contenait.
  await camille.del('/admin/topics/music');
  const back = await camille.post('/admin/topics/music/restore');
  assert.ok((await at('vinyl-records')) && !back.removed.some((r) => r.id === 'vinyl-records'));

  // Ajout classé par l'IA : dans une catégorie existante, ou dans une nouvelle si aucune ne convient.
  reply = () => ({ label: 'Escrime', parent: 'gardening', category: '' });
  const fencing = await camille.post('/admin/topics/ai', { label: 'escrime' });
  assert.equal(fencing.parent, 'gardening');
  assert.equal(fencing.category, null);
  assert.equal((await at(fencing.id)).parent, 'gardening');
  assert.equal((await camille.call('POST', '/admin/topics/ai', { label: 'ESCRIME' })).status, 409, 'déjà dans l’arbre');
  reply = () => ({ label: 'Cerf-volant', parent: 'gardening', category: 'Vol libre' });
  const kite = await camille.post('/admin/topics/ai', { label: 'cerf-volant' });
  assert.equal(kite.category, 'Vol libre');
  assert.equal((await at(kite.parent)).parent, 'gardening');
  assert.equal((await at(kite.id)).parent, kite.parent);
  reply = () => ({ label: 'Deltaplane', parent: 'gardening', category: 'vol LIBRE' });
  assert.equal((await camille.post('/admin/topics/ai', { label: 'Deltaplane' })).parent, kite.parent, 'la catégorie existante est reprise');
  reply = () => ({ label: 'Truc', parent: 'inventé', category: '' });
  assert.equal((await camille.post('/admin/topics/ai', { label: 'Truc' })).parent, 'other', 'parent inconnu : Autres');
  reply = () => null;
  assert.equal((await camille.call('POST', '/admin/topics/ai', { label: 'Panne' })).status, 502);
  assert.equal((await basile.call('POST', '/admin/topics/ai', { label: 'Intrus' })).status, 403);
});

test('fêtes : un cadeau compte pour la sienne, offert ou non, et pas pour les autres', async () => {
  const soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(5, 10);
  const { person } = await camille.post('/people', { name: 'Zoé', relation: 'ami', birthday: soon });
  const u = `/people/${person.id}`;
  const [idea] = (await camille.post(`${u}/ideas/own`, { title: 'Ukulélé soprano' })).ideas;
  const set = (body) => camille.patch(`${u}/ideas/${idea.id}`, body);
  const gifts = (r, kind) => r.person.events.find((e) => e.kind === kind).gifts;
  assert.equal((await camille.call('PATCH', `${u}/ideas/${idea.id}`, { paid: 10 })).status, 400, 'pas encore réservé');

  let r = await set({ status: 'reserved' });
  const noel = r.person.events.find((e) => e.kind === 'noel').event;
  r = await set({ event: noel });
  assert.deepEqual([gifts(r, 'noel'), gifts(r, 'anniversaire')], [1, 0]);
  assert.equal((await camille.call('PATCH', `${u}/ideas/${idea.id}`, { event: 'noel:1999-12-25' })).status, 400);
  await set({ progress: 'bought', paid: '45,50' });
  const row = async () => {
    const s = (await camille.get('/board')).sections.find((x) => x.key === noel);
    return { s, row: s.rows.find((x) => x.person.id === person.id) };
  };
  let b = await row();
  assert.deepEqual([b.row.gifts[0].progress, b.row.gifts[0].paid, b.s.spent >= 45.5], ['bought', 45.5, true]);
  const put = await camille.put('/board/budget', { event: noel, amount: '300' });
  assert.equal(put.sections.find((x) => x.key === noel).budget, 300);
  assert.equal((await camille.call('PUT', '/board/budget', { event: 'noel:1999-12-25', amount: 3 })).status, 400);

  // Offert : toujours compté pour cette fête, et « finalement pas encore » ne perd rien.
  r = await set({ status: 'given' });
  assert.equal(gifts(r, 'noel'), 1);
  r = await set({ status: 'reserved' });
  assert.deepEqual([r.ideas[0].progress, r.ideas[0].paid, r.ideas[0].event], ['bought', 45.5, noel]);

  // L'anniversaire change de date : le cadeau prévu suit.
  await set({ event: r.person.events.find((e) => e.kind === 'anniversaire').event });
  const later = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(5, 10);
  r = await camille.patch(u, { birthday: later });
  assert.equal(gifts(r, 'anniversaire'), 1);
  // Y renoncer remet tout à zéro.
  r = await set({ status: 'kept' });
  assert.deepEqual([r.ideas[0].event, r.ideas[0].progress, r.ideas[0].paid], [null, 'chosen', undefined]);
});

test('« ça lui a plu ? » confirme des goûts, et se reprend', async () => {
  const { person } = await camille.post('/people', { name: 'Gil', relation: 'ami', interests: [{ label: 'poterie' }] });
  const u = `/people/${person.id}`;
  const [idea] = (await camille.post(`${u}/ideas/own`, { title: 'Stage de poterie et vinyles' })).ideas;
  const set = (body) => camille.patch(`${u}/ideas/${idea.id}`, body);
  const level = async (id) => (await camille.get(`${u}/tastes`)).tastes.find((t) => t.id === id)?.level;
  const has = async () => (await camille.get(`${u}/belongings`)).belongings.length;
  assert.equal((await camille.call('PATCH', `${u}/ideas/${idea.id}`, { feedback: 'love' })).status, 400, 'pas encore offert');
  await set({ status: 'reserved' });
  await set({ status: 'given' });
  await set({ feedback: 'love' });
  assert.deepEqual([await level('pottery'), await level('vinyl-records'), await has()], [2, 2, 1]);
  await set({ feedback: 'swapped' });
  assert.deepEqual([await level('pottery'), await level('vinyl-records'), await has()], [1, undefined, 0], 'le niveau d’avant revient, et l’objet n’est plus là');
  await set({ feedback: 'good' });
  assert.equal(await has(), 1);
  const r = await set({ feedback: null });
  assert.equal(r.ideas[0].feedback, null);
  assert.equal(await level('vinyl-records'), undefined);
});

test('écarter avec une raison, demander « plutôt comme ça », se passer de livraison', async () => {
  const { person } = await camille.post('/people', { name: 'Paul', relation: 'ami', interests: ['poterie', 'vinyles', 'trail', 'cuisine', 'randonnée', 'jazz'].map((label) => ({ label })) });
  const u = `/people/${person.id}`;
  const news = (r) => r.ideas.filter((i) => i.status === 'new');
  const list = news(await camille.post(`${u}/ideas`, { occasion: 'Noël' }));
  const from = list.find((i) => i.priceMax >= 40);
  const r = await camille.post(`${u}/ideas/${from.id}/swap`, { tweak: 'price' });
  const cheaper = r.ideas.find((i) => i.id === r.swapped);
  assert.ok(cheaper.priceMax < from.priceMax, `${cheaper.priceMax} contre ${from.priceMax}`);
  assert.deepEqual(news(r).length, list.length, 'les autres restent');
  assert.ok(!r.ideas.some((i) => i.id === from.id));
  const lived = await camille.post(`${u}/ideas/${cheaper.id}/swap`, { tweak: 'together' });
  assert.notEqual(lived.ideas.find((i) => i.id === lived.swapped).kind, 'objet');
  assert.equal((await camille.call('POST', `${u}/ideas/${lived.swapped}/swap`, { tweak: 'constructor' })).status, 400);
  await camille.patch(`${u}/ideas/${lived.swapped}`, { status: 'dismissed', reason: 'style' });

  const fast = news(await camille.post(`${u}/ideas`, { occasion: 'Noël', fast: true }));
  assert.ok(fast.length && fast.every((i) => i.quick));
  assert.notEqual(fast[0].kind, 'objet', 'ce qui se fait ou se vit passe devant');
});

test('l’IA reçoit les raisons, l’accueil et le délai ; le mot retrouve le prénom', async () => {
  const baseUrl = `http://127.0.0.1:${llm.address().port}/v1`;
  const ada = await account('Ada');
  await ada.post('/me/engines', { provider: 'openai_compatible', model: 'faux', baseUrl, apiKey: 'cle-ada' });
  const { person } = await ada.post('/people', { name: 'Nils', relation: 'ami' });
  const u = `/people/${person.id}`;
  for (const title of ['Globe lumineux', 'Couteau pliant']) await ada.post(`${u}/ideas/own`, { title });
  const { ideas } = await ada.get(`${u}/ideas`);
  const of = (title) => `${u}/ideas/${ideas.find((i) => i.title === title).id}`;
  await ada.patch(of('Globe lumineux'), { status: 'dismissed', reason: 'plain' });
  await ada.patch(of('Couteau pliant'), { status: 'reserved' });
  await ada.patch(of('Couteau pliant'), { status: 'given' });
  await ada.patch(of('Couteau pliant'), { feedback: 'meh' });
  reply = () => ({ ideas: [{ title: 'Carte du ciel', why: 'Pour les soirs clairs.', basedOn: [], priceMin: 10, priceMax: 20, kind: 'objet', search: 'carte du ciel', quick: 'En librairie.' }] });
  const r = await ada.post(`${u}/ideas`, { occasion: 'Noël', fast: true });
  const prompt = asked.at(-1);
  for (const x of [/Globe lumineux : trop banal/, /Couteau pliant : accueil tiède/, /sans aucune livraison/]) assert.match(prompt, x);
  const idea = r.ideas.find((i) => i.title === 'Carte du ciel');
  assert.equal(idea.quick, 'En librairie.');

  assert.equal((await ada.call('POST', `${u}/ideas/${idea.id}/card`)).status, 409, 'pas encore réservé');
  await ada.patch(`${u}/ideas/${idea.id}`, { status: 'reserved' });
  await ada.post(`${u}/notes`, { kind: 'talked', text: 'regarder les étoiles avec Nils' });
  reply = () => ({ text: '[prénom], tu parlais des étoiles. Joyeux Noël !' });
  const card = await ada.post(`${u}/ideas/${idea.id}/card`);
  assert.deepEqual(card, { text: 'Nils, tu parlais des étoiles. Joyeux Noël !', ai: true });
  assert.ok(!asked.at(-1).includes('Nils'), 'le prénom ne part pas');
  await ada.post(`${u}/notes`, { kind: 'talked', text: 'un télescope' });
  reply = () => null;
  const plain = await ada.post(`${u}/ideas/${idea.id}/card`);
  assert.equal(plain.ai, false);
  assert.match(plain.text, /^Nils,\nJoyeux Noël !\nTu m’avais parlé d’un télescope\./);
  reply = () => ({});
});

test('cadeau commun : chacun sa part, sans rien dire du prix payé ni du mot', async () => {
  const { person } = await camille.post('/people', { name: 'Mamie', relation: 'grand-parent' });
  const u = `/people/${person.id}`;
  const ben = await account('Ben');
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'contribute' });
  await ben.post(`/invites/${token(link)}/accept`, { relation: 'grand-parent' });
  const [idea] = (await camille.post(`${u}/ideas/own`, { title: 'Fauteuil' })).ideas;
  const share = `${u}/ideas/${idea.id}/share`;
  assert.equal((await ben.call('PUT', share, { amount: 20 })).status, 409, 'pas encore commun');
  await camille.patch(`${u}/ideas/${idea.id}`, { status: 'reserved' });
  await camille.patch(`${u}/ideas/${idea.id}`, { shared: true, paid: 200, card: 'mot secret' });
  await ben.put(share, { amount: '20' });
  await camille.put(share, { amount: 30 });
  const seen = (await ben.get(`${u}/ideas`)).ideas[0];
  assert.deepEqual(seen.shares.map((s) => [s.name, s.amount, s.me]), [['Ben', 20, true], ['Camille', 30, false]]);
  assert.ok(!('paid' in seen) && !('card' in seen));
  const mine = (await ben.get('/board')).sections.find((s) => s.kind === 'noel');
  assert.deepEqual([mine.planned, mine.spent], [20, 0]);
  assert.equal((await ben.call('PATCH', `${u}/ideas/${idea.id}`, { progress: 'bought' })).status, 409);
  await ben.put(share, { amount: '' });
  assert.equal((await ben.get(`${u}/ideas`)).ideas[0].shares.length, 1);
  await ben.put(share, { amount: 20 });
  // Qui s'en occupait s'en va : le cadeau redevient une idée, sans parts orphelines.
  await camille.del(u);
  const left = (await ben.get(`${u}/ideas`)).ideas[0];
  assert.deepEqual([left.status, left.shared, left.shares], ['kept', false, []]);
});

test('répondre sans compte : la parole de la personne, sans voir les surprises', async () => {
  const { person } = await camille.post('/people', { name: 'Odile', relation: 'grand-parent' });
  const u = `/people/${person.id}`;
  await camille.put(`${u}/tastes`, { topic: 'pottery', level: 2 });
  await camille.post(`${u}/ideas/own`, { title: 'Surprise cachée' });
  await camille.post(`${u}/wishes`, { title: 'Entendue par Camille' });
  const { path: link } = await camille.post(`${u}/guest`);
  assert.match(link, /^#\/reply\//);
  const g = `/guest/${token(link)}`;
  const odile = browser();
  const first = await odile.get(g);
  assert.deepEqual([first.person.name, first.from, first.person.likes], ['Odile', 'Camille', 0]);
  const { cards } = await odile.get(`${g}/cards`);
  await odile.post(`${g}/cards`, { key: cards[0].key, answer: 'love' });
  const { wishes } = await odile.post(`${g}/wishes`, { title: 'Un beau plaid', url: 'http://127.0.0.1/secret' });
  const seen = JSON.stringify([first, cards, wishes, await odile.get(g)]);
  for (const secret of ['Surprise', 'Entendue', 'pottery', person.id]) assert.ok(!seen.includes(secret), `${secret} a fuité`);

  const wish = (await camille.get(`${u}/ideas`)).ideas.find((i) => i.title === 'Un beau plaid');
  assert.deepEqual([wish.wished, wish.url], ['self', null]);
  // Un proche ne réécrit pas, par l'API, ce que la personne a demandé.
  assert.equal((await camille.call('PUT', `${u}/ideas/${wish.id}/edit`, { title: 'Réécrit', url: 'https://exemple.org/autre' })).status, 403);
  const kept = (await camille.get(`${u}/ideas`)).ideas.find((i) => i.id === wish.id);
  assert.deepEqual([kept.title, kept.url], ['Un beau plaid', null]);
  assert.ok((await camille.get(`${u}/tastes`)).tastes.some((t) => t.source === 'self'));
  assert.ok((await camille.get(`${u}/invites`)).guest.usedAt);
  assert.ok(!JSON.stringify((await camille.get('/me/export')).demandes).includes('plaid'), 'ce n’est pas une demande de Camille');
  // Le lien n'ouvre rien d'autre, et s'arrête quand on le désactive, ou quand la personne relie son compte.
  assert.equal((await odile.call('GET', u)).status, 401);
  assert.equal((await basile.call('POST', `${u}/guest`)).status, 404);
  await camille.del(`${u}/guest`);
  assert.equal((await odile.call('GET', g)).status, 404);
  const { path: again } = await camille.post(`${u}/guest`);
  const real = await account('Odile');
  const { path: claim } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await real.post(`/invites/${token(claim)}/accept`, {});
  assert.equal((await odile.call('GET', `/guest/${token(again)}`)).status, 404);
  assert.equal((await camille.call('POST', `${u}/guest`)).status, 400);
  for (const [m, x] of [['POST', `/ideas/${wish.id}/card`], ['PUT', `/ideas/${wish.id}/share`], ['PATCH', `/ideas/${wish.id}`], ['POST', `/ideas/${wish.id}/swap`]]) assert.equal((await real.call(m, u + x, {})).status, 403, x);
});

test('noté sans réseau : un envoi répété n’est gardé qu’une fois', async () => {
  const { person } = await camille.post('/people', { name: 'Ugo', relation: 'ami' });
  const u = `/people/${person.id}`;
  const ref = '7b0f3c1e-1111-4222-8333-abcdefabcdef';
  for (let i = 0; i < 2; i++) await camille.post(`${u}/notes`, { kind: 'talked', text: 'un voyage', ref });
  assert.equal((await camille.get(`${u}/notes`)).notes.length, 1);
  // Le même identifiant chez quelqu'un d'autre ne touche pas à cette note.
  const { person: other } = await basile.post('/people', { name: 'Iris', relation: 'ami' });
  const { note } = await basile.post(`/people/${other.id}/notes`, { kind: 'talked', text: 'autre chose', ref });
  assert.notEqual(note.id, ref);
  const idea = '7b0f3c1e-1111-4222-8333-abcdefabcde0';
  for (let i = 0; i < 2; i++) await camille.post(`${u}/ideas/own`, { title: 'Valise', ref: idea });
  assert.equal((await camille.get(`${u}/ideas`)).ideas.length, 1);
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

test('changer son mot de passe annule le lien « mot de passe oublié »', async () => {
  const d = await account('Dominique');
  const { user } = await d.get('/auth/me');
  const { users } = await camille.get('/admin');
  const { path: link } = await camille.post(`/admin/users/${users.find((u) => u.email === user.email).id}/reset-link`);
  assert.equal((await browser().call('GET', `/auth/reset/${token(link)}`)).status, 200);
  await d.post('/me/password', { password: 'un mot de passe long', next: 'un tout autre mot de passe' });
  assert.equal((await browser().call('GET', `/auth/reset/${token(link)}`)).status, 404);
});

test('les fichiers de l’interface et les polices sont servis', async () => {
  for (const f of ['/', '/css/app.css', '/js/app.js', '/fonts/display.woff2', '/fonts/text.woff2', '/fonts/display-ext.woff2', '/fonts/text-ext.woff2', '/favicon.svg', '/manifest.webmanifest', '/sw.js', '/js/theme.js', '/icons/icon-192.png', '/icons/maskable-512.png']) {
    assert.equal((await fetch(base + f)).status, 200, f);
  }
});

test('poids des goûts : soi-même devant parent, fratrie, puis cousin', async () => {
  const parent = await account('Parent');
  const fratrie = await account('Fratrie');
  const cousin = await account('Cousin');
  const { person } = await parent.post('/people', { name: 'Noam', relation: 'enfant' });
  const invF = await parent.post(`/people/${person.id}/invites`, { kind: 'contribute' });
  await fratrie.post(`/invites/${token(invF.path)}/accept`, { relation: 'fratrie' });
  const invC = await parent.post(`/people/${person.id}/invites`, { kind: 'contribute' });
  await cousin.post(`/invites/${token(invC.path)}/accept`, { relation: 'famille' });
  const invSelf = await parent.post(`/people/${person.id}/invites`, { kind: 'claim' });
  const noam = await account('Noam');
  await noam.post(`/invites/${token(invSelf.path)}/accept`, {});

  await parent.put(`/people/${person.id}/tastes`, { topic: 'hiking', level: 2 });
  await fratrie.put(`/people/${person.id}/tastes`, { topic: 'tea-infusions', level: 1 });
  await cousin.put(`/people/${person.id}/tastes`, { topic: 'board-games', level: 1 });
  // Le cousin ne peut pas écraser ce qu'un parent a noté.
  await cousin.put(`/people/${person.id}/tastes`, { topic: 'hiking', level: -1 });
  // La personne elle-même l'emporte toujours.
  await noam.put(`/people/${person.id}/tastes`, { topic: 'coffee', level: 1 });
  await noam.put(`/people/${person.id}/tastes`, { topic: 'tea-infusions', level: 2 });

  const { tastes } = await parent.get(`/people/${person.id}/tastes`);
  const byId = new Map(tastes.map((t) => [t.id, t]));
  assert.equal(byId.get('coffee').weight, 1);
  assert.equal(byId.get('tea-infusions').weight, 1);
  assert.equal(byId.get('tea-infusions').level, 2);
  assert.equal(byId.get('hiking').weight, 0.85);
  assert.equal(byId.get('hiking').level, 2);
  assert.equal(byId.get('board-games').weight, 0.45);
});

test('nouvelles fonctions : repères, année de naissance, notes modifiées/épinglées, photos, idées enrichies, commentaires, remboursement', async () => {
  const { person } = await camille.post('/people', { name: 'Léo', relation: 'enfant', birthday: '06-15', birthYear: 2018 });
  const u = `/people/${person.id}`;
  assert.equal(person.age.exact, true);
  assert.ok(person.age.from >= 7 && person.age.from <= 10);

  // Repères fixes & épinglage
  const { person: updated } = await camille.patch(u, { specs: 'Pointure 34\nAllergie : arachides', pinned: true });
  assert.equal(updated.specs, 'Pointure 34\nAllergie : arachides');
  assert.equal(updated.pinned, true);

  // Note modifiée et épinglée
  const { note } = await camille.post(`${u}/notes`, { kind: 'other', text: 'Aime le bleu' });
  const { note: edited } = await camille.patch(`${u}/notes/${note.id}`, { text: 'Aime le vert', pinned: true });
  assert.equal(edited.text, 'Aime le vert');
  assert.equal(edited.pinned, true);

  // Photo jointe à une note (tiny valid 1x1 PNG)
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const { photo } = await camille.post(`${u}/photos`, { ownerKind: 'note', ownerId: note.id, dataUrl: png });
  assert.ok(photo.id);
  const { notes } = await camille.get(`${u}/notes`);
  assert.equal(notes[0].photos.length, 1);

  // Supprimer une note ou un objet possédé supprime aussi ses photos jointes
  const { note: tempNote } = await camille.post(`${u}/notes`, { kind: 'other', text: 'Note éphémère' });
  const { photo: tempNotePhoto } = await camille.post(`${u}/photos`, { ownerKind: 'note', ownerId: tempNote.id, dataUrl: png });
  await camille.del(`${u}/notes/${tempNote.id}`);
  assert.equal((await camille.call('GET', `${u}/photos/${tempNotePhoto.id}`)).status, 404);
  const { belongings } = await camille.post(`${u}/belongings`, { label: 'Écharpe rouge' });
  const scarf = belongings.find((b) => b.label === 'Écharpe rouge');
  const { photo: scarfPhoto } = await camille.post(`${u}/photos`, { ownerKind: 'belonging', ownerId: scarf.id, dataUrl: png });
  await camille.del(`${u}/belongings/${scarf.id}`);
  assert.equal((await camille.call('GET', `${u}/photos/${scarfPhoto.id}`)).status, 404);

  // Idée personnelle avec lien, prix et édition
  const { id: ideaId, ideas } = await camille.post(`${u}/ideas/own`, { title: 'Trottinette', url: 'https://exemple.org/trot', price: '89', criteria: 'Pliable' });
  const created = ideas.find((i) => i.id === ideaId);
  assert.equal(created.priceMax, 89);
  assert.equal(created.url, 'https://exemple.org/trot');
  const { ideas: afterEdit } = await camille.put(`${u}/ideas/${ideaId}/edit`, { title: 'Trottinette bleue', url: 'https://exemple.org/trot', price: '95', criteria: 'Pliable' });
  assert.equal(afterEdit.find((i) => i.id === ideaId).title, 'Trottinette bleue');
  assert.equal(afterEdit.find((i) => i.id === ideaId).priceMax, 95);

  // Partage, commentaires et statut remboursé
  const { path: inv } = await camille.post(`${u}/invites`, { kind: 'contribute' });
  await basile.post(`/invites/${token(inv)}/accept`, { relation: 'parent' });
  await camille.patch(`${u}/ideas/${ideaId}`, { status: 'reserved', shared: true });
  await basile.put(`${u}/ideas/${ideaId}/share`, { amount: '40' });
  const basileId = (await basile.get('/auth/me')).user.id;
  await camille.patch(`${u}/ideas/${ideaId}/share/${basileId}`, { paid: true });
  const { ideas: sharedIdeas } = await camille.get(`${u}/ideas`);
  assert.equal(sharedIdeas.find((i) => i.id === ideaId).shares[0].paid, true);

  const { comments } = await basile.post(`${u}/ideas/${ideaId}/comments`, { text: 'Je peux passer en magasin samedi.' });
  assert.equal(comments.length, 1);
  assert.equal((await camille.get(`${u}/ideas/${ideaId}/comments`)).comments[0].text, 'Je peux passer en magasin samedi.');

  // Fêtes personnalisées, budget, export .ics et liste de courses
  const { event } = await camille.post('/events', { title: 'Fête des Mères', date: '2026-05-31', recurring: true });
  assert.ok(event.key.startsWith('custom:'));
  await camille.put('/board/budget', { event: event.key, amount: '80' });
  const board = await camille.get('/board');
  assert.equal(board.sections.find((s) => s.key === event.key).budget, 80);

  const icsRes = await camille.call('GET', '/calendar.ics');
  assert.equal(icsRes.status, 200);

  const shopping = await camille.get('/shopping');
  assert.ok(shopping.items.some((x) => x.id === ideaId));

  // Recherche globale
  const { results } = await camille.get('/search?q=Trottinette');
  assert.ok(results.some((r) => r.kind === 'idea' && r.personId === person.id));

  // Fusion de doublon
  const { person: dup } = await camille.post('/people', { name: 'Leo bis', relation: 'enfant' });
  await camille.post(`/people/${dup.id}/notes`, { kind: 'other', text: 'Note de la fiche en double' });
  await camille.post(`${u}/merge`, { sourceId: dup.id });
  const mergedNotes = await camille.get(`${u}/notes`);
  assert.ok(mergedNotes.notes.some((n) => n.text === 'Note de la fiche en double'));

  // Liste publique (lecture seule + réservation anonyme)
  const { self } = await camille.get('/home');
  const { wishes } = await camille.post(`/people/${self.id}/wishes`, { title: 'Album vinyle rare', priority: true });
  const w = wishes.find((x) => x.title === 'Album vinyle rare');
  assert.equal(w.priority, true);
  const { path: pubPath } = await camille.post(`/people/${self.id}/wishlist-link`);
  const pubTok = token(pubPath);
  const pub = await (await fetch(`${base}/api/wishlist/${pubTok}`)).json();
  assert.equal(pub.wishes[0].title, 'Album vinyle rare');
  assert.equal(pub.wishes[0].priority, true);
  const claimed = await (await fetch(`${base}/api/wishlist/${pubTok}/${w.id}/claim`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GiftFinder': '1' }, body: JSON.stringify({ claim: true, name: 'Tante Claire' }) })).json();
  assert.equal(claimed.wishes[0].claimed, true);
  // La personne qui ouvre sa propre liste n'apprend pas ce qui est pris, et ne peut rien réserver.
  const mine = await camille.get(`/wishlist/${pubTok}`);
  assert.equal(mine.own, true);
  assert.equal('claimed' in mine.wishes[0] || 'claimedExternally' in mine.wishes[0], false);
  assert.equal((await camille.call('POST', `/wishlist/${pubTok}/${w.id}/claim`, { claim: false })).status, 403);

  // Un proche qui quitte le profil ne laisse pas son lien de liste publique actif.
  const paul = await account('Paul');
  const { path: paulInvite } = await camille.post(`${u}/invites`, { kind: 'contribute' });
  await paul.post(`/invites/${token(paulInvite)}/accept`, { relation: 'ami' });
  const { path: paulPubPath } = await paul.post(`${u}/wishlist-link`);
  const paulPubTok = token(paulPubPath);
  assert.equal((await fetch(`${base}/api/wishlist/${paulPubTok}`)).status, 200);
  await paul.del(u);
  assert.equal((await fetch(`${base}/api/wishlist/${paulPubTok}`)).status, 404);
});

test('relance « offert ? » après une fête personnalisée passée', async () => {
  const camille = await account('Camille');
  const { person } = await camille.post('/people', { name: 'Nora', relation: 'ami' });
  const u = `/people/${person.id}`;
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const reserve = async (title, date, recurring) => {
    const { event } = await camille.post('/events', { title: `Fête ${title}`, date, recurring });
    const { id } = await camille.post(`${u}/ideas/own`, { title });
    await camille.patch(`${u}/ideas/${id}`, { status: 'reserved' });
    await camille.patch(`${u}/ideas/${id}`, { event: event.key });
    return { id, event };
  };
  const past = (await reserve('Lampe', day(-5), false)).id;
  const yearly = await reserve('Plaid', day(-5), true);
  await reserve('Carnet', day(20), false);
  const asked = async () => (await camille.get('/home')).asks.filter((a) => a.ask === 'given').map((a) => a.id).sort();
  // La fête annuelle pointe désormais vers la prochaine occurrence datée : seule la fête passée est relancée.
  assert.deepEqual(await asked(), [past]);

  // Un cadeau daté sur l'occurrence passée d'une fête annuelle est bien relancé.
  const { DatabaseSync } = await import('node:sqlite');
  const sqlite = new DatabaseSync(path.join(dir, 'giftfinder.db'));
  try {
    sqlite.prepare("UPDATE ideas SET event = ?, updated_at = datetime('now', '-10 days') WHERE uuid = ?").run(`custom:${yearly.event.id}:${day(-5)}`, yearly.id);
  } finally {
    sqlite.close();
  }
  assert.deepEqual(await asked(), [past, yearly.id].sort());
});

test('recherche globale : accents, casse, son propre profil, et surprises gardées', async () => {
  const camille = await account('Camille');
  const { person } = await camille.post('/people', { name: 'Léa', relation: 'conjoint' });
  const u = `/people/${person.id}`;
  const find = async (b, text) => (await b.get(`/search?q=${encodeURIComponent(text)}`)).results;
  await camille.post(`${u}/notes`, { kind: 'other', text: 'Reprendre la poterie à la rentrée' });
  await camille.post(`${u}/ideas/own`, { title: 'Écharpe d’hiver secrète' });
  await camille.post(`${u}/belongings`, { label: 'Théière secrète' });
  await camille.patch(u, { specs: 'Pointure secrète : 38' });
  for (const text of ['lea', 'LÉA']) assert.ok((await find(camille, text)).some((r) => r.kind === 'person'), text);
  assert.equal((await find(camille, 'RENTREE'))[0].kind, 'note');
  assert.equal((await find(camille, "echarpe d'hiver"))[0].kind, 'idea');
  assert.equal((await find(camille, '%%')).length, 0);

  // Léa relie son compte : elle retrouve ce qu'elle écrit, jamais ce que Camille a noté.
  const lea = await account('Léa');
  const { path: link } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await lea.post(`/invites/${token(link)}/accept`, {});
  assert.deepEqual(await find(lea, 'secrete'), []);
  assert.deepEqual(await find(lea, 'rentree'), []);
  await lea.post(`${u}/wishes`, { title: 'Vélo électrique' });
  await lea.post(`${u}/notes`, { kind: 'other', text: 'Mon vélo est cassé' });
  assert.deepEqual((await find(lea, 'velo')).map((r) => r.href), [`#/p/${person.id}/wishes`, `#/p/${person.id}/notebook`]);
  assert.deepEqual((await find(camille, 'velo')).map((r) => r.href), [`#/p/${person.id}/ideas`, `#/p/${person.id}/notebook`]);
});

test('vue d’ensemble : totaux globaux, budgets par fête et par enfant', async () => {
  const { person: child } = await camille.post('/people', { name: 'Mia', relation: 'enfant', birthday: '07-14' });
  const { person: friend } = await camille.post('/people', { name: 'Tom', relation: 'ami' });
  const noel = (await camille.get('/board')).sections.find((s) => s.kind === 'noel').key;

  const { id: g1 } = await camille.post(`/people/${child.id}/ideas/own`, { title: 'Lego Espace', price: '60' });
  await camille.patch(`/people/${child.id}/ideas/${g1}`, { status: 'reserved', event: noel, progress: 'bought', paid: 55 });

  const { id: g2 } = await camille.post(`/people/${friend.id}/ideas/own`, { title: 'Roman policier', price: '22' });
  await camille.patch(`/people/${friend.id}/ideas/${g2}`, { status: 'reserved', event: noel, progress: 'chosen' });

  await camille.put('/board/budget', { event: noel, amount: '120' });
  const ov = await camille.put('/overview/budget', { personId: child.id, amount: '80' });

  const mia = ov.people.find((p) => p.id === child.id);
  const tom = ov.people.find((p) => p.id === friend.id);
  assert.equal(mia.isChild, true);
  assert.equal(mia.budget, 80);
  assert.equal(mia.spent, 55);
  assert.equal(mia.left, 25);
  assert.equal(mia.gifts.length, 1);
  assert.equal(tom.isChild, false);
  assert.equal(tom.planned, 22);

  const noelEv = ov.events.find((e) => e.key === noel);
  assert.ok(noelEv.budget >= 120);
  assert.ok(ov.totals.spent >= 55);
  assert.ok(ov.totals.planned >= 22);
  assert.equal(ov.totals.total, Math.round((ov.totals.spent + ov.totals.planned) * 100) / 100);
  assert.ok(ov.totals.budgetPeople >= 80);
  assert.ok(ov.totals.childrenCount >= 1);

  assert.equal((await camille.call('PUT', '/overview/budget', { personId: '00000000-0000-0000-0000-000000000000', amount: '50' })).status, 404);
  assert.equal((await camille.call('PUT', '/overview/budget', { personId: child.id, amount: 'abc' })).status, 400);
});

test('groupes partagés : bannière d’accueil, fusion de doublon, étanchéité des collègues, admin seul autorisé et réciprocité', async () => {
  const papa = await account('Papa');
  const maman = await account('Maman');
  const leo = await account('Leo');
  const emma = await account('Emma');
  const collegue = await account('Marc');

  const { person: pMaman } = await papa.post('/people', { name: 'Maman', relation: 'conjoint' });
  const { person: pLeo } = await papa.post('/people', { name: 'Léo', relation: 'enfant' });
  const { person: pEmma } = await papa.post('/people', { name: 'Emma', relation: 'enfant' });
  const { person: pArthur } = await papa.post('/people', { name: 'Arthur', relation: 'enfant' }); // sans compte
  const { person: pMarc } = await papa.post('/people', { name: 'Marc', relation: 'collegue' });

  // Maman et Léo ont déjà relié leur fiche avant la création du groupe (et Marc aussi, sans réciprocité).
  const invMaman = await papa.post(`/people/${pMaman.id}/invites`, { kind: 'claim', shareSelf: false });
  await maman.post(`/invites/${token(invMaman.path)}/accept`, {});
  const invLeo = await papa.post(`/people/${pLeo.id}/invites`, { kind: 'claim', shareSelf: false });
  await leo.post(`/invites/${token(invLeo.path)}/accept`, {});
  const invMarc = await papa.post(`/people/${pMarc.id}/invites`, { kind: 'claim', shareSelf: false });
  await collegue.post(`/invites/${token(invMarc.path)}/accept`, {});

  // Avant le groupe, Maman et Léo ne voient pas les autres fiches ; Maman avait commencé une fiche « Leo » en double.
  assert.equal((await maman.get('/home')).people.length, 0);
  const { person: dupLeo } = await maman.post('/people', { name: 'Leo', relation: 'enfant' });
  await maman.post(`/people/${dupLeo.id}/notes`, { kind: 'other', text: 'Aime les dinosaures' });

  // Papa crée le groupe « Famille » avec lui-même, Maman, Léo, Emma et Arthur (sans Marc).
  const { group } = await papa.post('/groups', {
    name: 'Famille',
    includeSelf: true,
    personIds: [pMaman.id, pLeo.id, pEmma.id, pArthur.id],
  });
  const papaSelfId = (await papa.get('/home')).self.id;

  // Tant que la bannière n'est pas acceptée, les fiches ne sont pas encore déversées ; Marc, lui, ne voit aucune bannière ni fiche.
  const marcHome = await collegue.get('/home');
  assert.equal(marcHome.groupInvites.length, 0);
  assert.equal(marcHome.people.length, 0);
  assert.equal((await collegue.call('GET', `/people/${pLeo.id}`)).status, 404);
  assert.equal((await collegue.call('POST', `/groups/${group.id}/join`, {})).status, 404);

  // Maman voit la bannière sur son accueil avec détection automatique de son doublon « Leo ».
  const mamanHomeBefore = await maman.get('/home');
  assert.equal(mamanHomeBefore.groupInvites.length, 1);
  const mInv = mamanHomeBefore.groupInvites[0];
  assert.equal(mInv.name, 'Famille');
  assert.equal(mInv.duplicates.length, 1);
  assert.deepEqual([mInv.duplicates[0].fromId, mInv.duplicates[0].intoId], [dupLeo.id, pLeo.id]);

  // Maman accepte la bannière en fusionnant son doublon.
  await maman.post(`/groups/${group.id}/join`, { merges: [{ fromId: dupLeo.id, intoId: pLeo.id }] });
  const mamanHome = await maman.get('/home');
  assert.equal(mamanHome.groupInvites.length, 0);
  const mamanById = new Map(mamanHome.people.map((p) => [p.id, p]));
  assert.equal(mamanHome.people.length, 4); // Papa, Léo, Emma, Arthur (jamais elle-même, ni le doublon)
  assert.equal(mamanById.get(papaSelfId).relation, 'conjoint');
  assert.equal(mamanById.get(pLeo.id).relation, 'enfant');
  assert.equal(mamanById.get(pEmma.id).relation, 'enfant');
  assert.equal(mamanById.get(pArthur.id).relation, 'enfant');
  assert.equal(mamanById.has(pMaman.id), false);
  // Les surprises pour Maman restent secrètes, et sa note sur Léo a bien rejoint la fiche commune.
  await papa.post(`/people/${pMaman.id}/ideas/own`, { title: 'Écharpe en cachemire' });
  assert.equal((await maman.call('GET', `/people/${pMaman.id}/ideas`)).status, 403);
  const leoNotes = await papa.get(`/people/${pLeo.id}/notes`);
  assert.ok(leoNotes.notes.some((n) => n.text === 'Aime les dinosaures'));

  // Léo accepte la bannière : relations déduites (Papa & Maman = parent, Emma & Arthur = fratrie).
  await leo.post(`/groups/${group.id}/join`, {});
  const leoHome = await leo.get('/home');
  const leoById = new Map(leoHome.people.map((p) => [p.id, p]));
  assert.equal(leoHome.people.length, 4);
  assert.equal(leoById.get(papaSelfId).relation, 'parent');
  assert.equal(leoById.get(pMaman.id).relation, 'parent');
  assert.equal(leoById.get(pEmma.id).relation, 'fratrie');
  assert.equal(leoById.get(pArthur.id).relation, 'fratrie');

  // Seul l'administrateur du groupe peut ajouter/retirer des personnes ou modifier le groupe.
  const { person: pAmiLeo } = await leo.post('/people', { name: 'Sami', relation: 'ami' });
  assert.equal((await leo.call('POST', `/groups/${group.id}/people`, { personId: pAmiLeo.id })).status, 403);
  assert.equal((await leo.call('DELETE', `/groups/${group.id}/people/${pEmma.id}`)).status, 403);
  assert.equal((await leo.call('PATCH', `/groups/${group.id}/`, { name: 'Autre' })).status, 403);
  assert.equal((await leo.call('POST', '/people', { name: 'Intrus', relation: 'ami', groupIds: [group.id] })).status, 403);

  // Papa (administrateur) ajoute Mamie directement dans le groupe : Maman et Léo la voient aussitôt.
  const { person: pMamie } = await papa.post('/people', { name: 'Mamie', relation: 'parent', groupIds: [group.id] });
  const leoAfterMamie = new Map((await leo.get('/home')).people.map((p) => [p.id, p]));
  assert.equal(leoAfterMamie.get(pMamie.id).relation, 'grand-parent');
  const mamanAfterMamie = new Map((await maman.get('/home')).people.map((p) => [p.id, p]));
  assert.equal(mamanAfterMamie.get(pMamie.id).relation, 'famille');

  // Emma relie son compte plus tard : l'acceptation signale l'invitation de groupe en attente, puis elle rejoint toute la famille.
  const invEmma = await papa.post(`/people/${pEmma.id}/invites`, { kind: 'claim', shareSelf: false });
  const acceptedEmma = await emma.post(`/invites/${token(invEmma.path)}/accept`, {});
  assert.equal(acceptedEmma.groupInvites, 1);
  await emma.post(`/groups/${group.id}/join`, {});
  assert.equal((await emma.get('/home')).people.length, 5); // Papa, Maman, Léo, Arthur, Mamie

  // Retrait d'une fiche ajoutée par erreur au groupe : ses accès liés au groupe disparaissent.
  await papa.post(`/groups/${group.id}/people`, { personId: pMarc.id });
  assert.equal((await collegue.get('/home')).groupInvites.length, 1);
  await papa.del(`/groups/${group.id}/people/${pMarc.id}`);
  assert.equal((await collegue.get('/home')).groupInvites.length, 0);
  assert.equal((await leo.call('GET', `/people/${pMarc.id}`)).status, 404);

  // Réciprocité 1-à-1 hors groupe : Léo invite son ami Sami avec shareSelf = true.
  const sami = await account('Sami');
  const invSami = await leo.post(`/people/${pAmiLeo.id}/invites`, { kind: 'claim', shareSelf: true });
  assert.equal((await browser().get(`/invites/${token(invSami.path)}`)).shareSelf, true);
  await sami.post(`/invites/${token(invSami.path)}/accept`, {});
  const samiHome = await sami.get('/home');
  assert.equal(samiHome.people.length, 1);
  assert.equal(samiHome.people[0].id, pLeo.id);
  assert.equal(samiHome.people[0].relation, 'ami');
  // Sami ne voit aucun autre membre de la famille de Léo.
  assert.equal((await sami.call('GET', `/people/${pEmma.id}`)).status, 404);
});

test('pondération temporelle et revalidation : cartes et zones manuelles remettent à 100 %', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { person } = await camille.post('/people', { name: 'Rémi', relation: 'ami' });
  const u = `/people/${person.id}`;

  // Ajoute un goût de l'arbre, un goût personnalisé, et un troisième qui sera écarté.
  await camille.put(`${u}/tastes`, { topic: 'pottery', level: 2 });
  await camille.put(`${u}/tastes`, { topic: 'hiking', level: 1 });
  const { added } = await camille.post(`${u}/tastes/quick`, { label: 'Origami japonais' });
  const customId = added[0];
  assert.ok(customId.startsWith('c:'));

  // Vieillit artificiellement les trois goûts de 400 jours.
  const sqlite = new DatabaseSync(path.join(dir, 'giftfinder.db'));
  try {
    const row = sqlite.prepare('SELECT id FROM people WHERE uuid = ?').get(person.id);
    sqlite.prepare("UPDATE interests SET updated_at = datetime('now', '-400 days') WHERE person_id = ?").run(row.id);
  } finally {
    sqlite.close();
  }

  const before = new Map((await camille.get(`${u}/tastes`)).tastes.map((t) => [t.id, t]));
  assert.equal(before.get('pottery').stale, true);
  assert.equal(before.get(customId).stale, true);
  assert.ok(before.get('pottery').freshness < 0.5, `fraîcheur attendue < 0.5, reçu ${before.get('pottery').freshness}`);
  assert.ok(before.get('pottery').ageDays >= 399);

  // Les cartes reposent la question pour les goûts anciens (arbre + manuel).
  const seenCards = [];
  for (let i = 0; i < 4 && !seenCards.some((c) => c.revalidate); i++) {
    const exclude = seenCards.map((c) => c.key).join(',');
    const { cards } = await camille.get(`${u}/cards${exclude ? `?exclude=${exclude}` : ''}`);
    if (!cards.length) break;
    seenCards.push(...cards);
  }
  const revalKeys = new Set(seenCards.filter((c) => c.revalidate).map((c) => c.key));
  assert.ok(revalKeys.has('t:pottery') || revalKeys.has(`t:${customId}`) || revalKeys.has('t:hiking'), 'au moins une carte à revalider remonte');

  // Revalidation manuelle d'un goût personnalisé : remet la pondération à 100 % et garde le niveau.
  const afterKeep = await camille.post(`${u}/tastes/revalidate`, { topic: customId, keep: true });
  const kept = afterKeep.tastes.find((t) => t.id === customId);
  assert.equal(kept.stale, false);
  assert.ok(kept.freshness > 0.99, `pondération attendue ~1, reçu ${kept.freshness}`);
  assert.equal(kept.level, 1);

  // Refus manuel d'un goût ancien : le retire.
  const afterDrop = await camille.post(`${u}/tastes/revalidate`, { topic: 'hiking', keep: false });
  assert.equal(afterDrop.tastes.some((t) => t.id === 'hiking'), false);

  // Revalidation par carte : remet aussi à 100 %.
  await camille.post(`${u}/cards`, { key: 't:pottery', answer: 'love' });
  const afterCard = new Map((await camille.get(`${u}/tastes`)).tastes.map((t) => [t.id, t]));
  assert.equal(afterCard.get('pottery').stale, false);
  assert.ok(afterCard.get('pottery').freshness > 0.99);
  assert.equal(afterCard.get('pottery').level, 2);

  // Confidentialité : un proche ne peut pas revalider un goût dit par la personne elle-même.
  const remi = await account('Rémi');
  const { path: claim } = await camille.post(`${u}/invites`, { kind: 'claim' });
  await remi.post(`/invites/${token(claim)}/accept`, {});
  await remi.put(`${u}/tastes`, { topic: 'coffee', level: 1 });
  assert.equal((await camille.call('POST', `${u}/tastes/revalidate`, { topic: 'coffee', keep: false })).status, 404);
});

test('idée secrète : seuls les proches choisis la voient, partout', async () => {
  const { person } = await camille.post('/people', { name: 'Mamie', relation: 'grand-parent' });
  const u = `/people/${person.id}`;
  const join = async (name) => {
    const b = await account(name);
    const { path: link } = await camille.post(`${u}/invites`, { kind: 'contribute' });
    await b.post(`/invites/${token(link)}/accept`, { relation: 'grand-parent' });
    return b;
  };
  const alice = await join('Alice');
  const bavard = await join('Bavard');
  const circle = (await camille.get(u)).circle;
  const idOf = (name) => circle.find((m) => m.name === name).id;

  const made = await camille.post(`${u}/ideas/own`, { title: 'Broche secrète', criteria: 'argentée', viewers: [idOf('Alice')] });
  const idea = made.id;
  const list = async (b) => (await b.get(`${u}/ideas`)).ideas;
  assert.deepEqual((await list(alice))[0].secret.names, ['Camille']);
  assert.equal((await list(alice))[0].canHide, false);
  assert.equal((await alice.call('PUT', `${u}/ideas/${idea}/viewers`, { viewers: null })).status, 403);
  await camille.patch(`${u}/ideas/${idea}`, { status: 'reserved' });

  const nothing = async (b) => {
    const seen = JSON.stringify([await b.get(`${u}/ideas`), await b.get('/home'), await b.get('/board'), await b.get('/overview'), await b.get('/search?q=broche'), await b.get('/me/export')]);
    assert.ok(!seen.includes('Broche') && !seen.includes(idea), 'l’idée secrète a fuité');
    assert.equal((await b.get('/home')).people.find((p) => p.id === person.id).reserved, 0);
    for (const [m, url, body] of [['PATCH', '', { status: 'reserved' }], ['GET', '/comments'], ['POST', '/comments', { text: 'vu' }], ['PUT', '/edit', { title: 'X' }], ['PUT', '/viewers', { viewers: null }]]) {
      assert.equal((await b.call(m, `${u}/ideas/${idea}${url}`, body)).status, 404, `${m} ${url}`);
    }
    assert.equal((await b.call('PUT', `${u}/criteria/${idea}`, { criteria: 'x' })).status, 404);
  };
  await nothing(bavard);
  // Qui rejoint plus tard ne la voit pas non plus.
  await nothing(await join('Tardif'));

  // Une liste refusée n'enregistre rien.
  assert.equal((await camille.call('POST', `${u}/ideas/own`, { title: 'Ratée', viewers: ['inconnu'] })).status, 400);
  assert.ok(!(await list(bavard)).some((i) => i.title === 'Ratée'));

  await camille.put(`${u}/ideas/${idea}/viewers`, { viewers: null });
  assert.equal((await list(bavard))[0].title, 'Broche secrète');
  assert.equal((await list(bavard))[0].secret, null);
});

test('moteurs de recherche : titre, description, robots, et rien d’indexable hors de l’accueil', async () => {
  const home = await fetch(`${base}/`);
  const html = await home.text();
  assert.equal(home.status, 200);
  for (const s of ['<title>GiftFinder : idées de cadeaux personnalisées</title>', 'name="description"', 'property="og:title"', 'application/ld+json', '<noscript>']) assert.ok(html.includes(s), s);
  // Sans adresse publique réglée, aucune adresse n'est inventée d'après la requête.
  assert.ok(!html.includes('rel="canonical"'));
  assert.equal((await fetch(`${base}/sitemap.xml`)).status, 404);
  assert.match(await (await fetch(`${base}/robots.txt`)).text(), /^User-agent: \*\nAllow: \//);
  assert.equal((await fetch(`${base}/api/about`)).headers.get('x-robots-tag'), 'noindex');
  assert.equal((await fetch(`${base}/nimporte`)).status, 404);
});

test('modification d’un profil : tout ou rien en cas d’erreur sur un champ', async () => {
  const user = await account('Atomic');
  const { person } = await user.post('/people', { name: 'Léon', relation: 'ami' });
  const bad = await user.call('PATCH', `/people/${person.id}`, { name: 'Léonard', birthday: '99-99' });
  assert.equal(bad.status, 400);
  const { person: after } = await user.get(`/people/${person.id}`);
  assert.equal(after.name, 'Léon');
});
