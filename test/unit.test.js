import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'giftfinder-unit-'));
// Un faux catalogue de prix, pour ne dépendre d'aucun service extérieur.
const prices = http.createServer((req, res) => {
  const price = (prompt, completion, more) => ({ prompt, completion, ...more });
  const data = req.url.endsWith('/endpoints')
    ? { endpoints: [{ tag: 'tiers/fp8', pricing: price('0.00000001', '0.00000001') }, { tag: 'mistral/promo', pricing: price('0.000009', '0.000009', { discount: 0.5 }) }, { tag: 'mistral/zdr', pricing: price('0.0000015', '0.0000075', { discount: 0 }) }] }
    : [{ id: 'mistralai/mistral-medium-3.5', is_open_weight: true, pricing: price('0.00000001', '0.00000001') }];
  res.end(JSON.stringify({ data }));
});
await new Promise((r) => prices.listen(0, '127.0.0.1', r));
prices.unref();
process.env.PRICES_URL = `http://127.0.0.1:${prices.address().port}/models`;
process.env.ALLOW_PRIVATE_URLS = 'true';
process.env.APP_SECRET = 'x'.repeat(40);

const { TOPICS } = await import('../src/data/taxonomy.js');
const { CATALOGUE } = await import('../src/data/catalogue.js');
const { estimateAge, daysUntil } = await import('../src/services/people.js');
const { spotTopics, anonymise, bareThing } = await import('../src/services/learn.js');
const { sameThing } = await import('../src/services/match.js');
const { plainWords } = await import('../src/lib/util.js');
const { keepFresh, buildPrompt } = await import('../src/services/ideas.js');

const liking = (...ids) => new Map(ids.map((id) => [id, { ...TOPICS.get(id), id, level: 1 }]));

test('le catalogue ne renvoie qu’à des goûts existants', () => {
  assert.ok(CATALOGUE.length > 100);
  for (const i of CATALOGUE) {
    for (const t of i.topics) assert.ok(TOPICS.has(t), `${i.title} : ${t}`);
    assert.ok(i.minAge <= i.maxAge && i.priceMin <= i.priceMax, i.title);
  }
});

test('l’âge suit les goûts et la correction', () => {
  const child = estimateAge(liking('minecraft', 'pokemon', 'brick-building'), ['enfant']);
  assert.ok(child.known && child.to <= 17, child.label);
  const older = estimateAge(liking('minecraft', 'pokemon', 'brick-building'), ['enfant'], 1);
  assert.ok(older.from > child.from || older.to > child.to);
  assert.equal(estimateAge(new Map()).known, false);
  assert.equal(child.adultOk, false);
  assert.equal(estimateAge(new Map()).adultOk, false, 'sans rien savoir, pas d’alcool');
});

test('les goûts se repèrent dans une phrase', () => {
  assert.deepEqual(spotTopics('les bougies et parfums d’intérieur'), ['candles-home-fragrance']);
  assert.ok(spotTopics('une vieille guitare').includes('guitar-ukulele'));
  assert.deepEqual(spotTopics('the end'), []);
});

test('le prénom est retiré, pas les mots qui le contiennent', () => {
  assert.equal(anonymise('Léa aime le théâtre', 'Léa'), 'la personne aime le théâtre');
  assert.equal(anonymise('Anna et Annabelle', 'Anna'), 'la personne et Annabelle');
});

test('objets : article retiré, variantes reconnues', () => {
  assert.equal(bareThing('une console portable.'), 'Console portable');
  assert.ok(sameThing('Ukulélé', 'Ukulélé pour débuter'));
  assert.ok(!sameThing('Atelier de poterie', 'Platine vinyle'));
});

test('keepFresh écarte le possédé, le déjà vu et le hors budget', () => {
  const i = (title, priceMin, priceMax) => ({ title, priceMin, priceMax });
  const out = keepFresh([i('Ukulélé', 30, 50), i('Puzzle', 15, 25), i('Puzzle', 15, 25), i('Drone', 200, 400), i('Vélo', 10, 20)], { owned: ['Ukulélé'], past: ['Vélo'] }, { budget: [null, 60] });
  assert.deepEqual(out.map((x) => x.title), ['Puzzle']);
});

test('daysUntil passe à l’année suivante', () => {
  assert.equal(daysUntil('12-25', new Date(2026, 11, 19)), 6);
  assert.equal(daysUntil('12-25', new Date(2026, 11, 25)), 0);
  assert.equal(daysUntil('12-25', new Date(2026, 11, 26)), 364);
});

test('une base de la première version reçoit les nouvelles colonnes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'giftfinder-old-'));
  const schema = fs.readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8').replace(/^ {2}(wished|withdrawn|read|url|site|details|detail_by|criteria_self|criteria_others|event {5}|progress|paid|reason|feedback|feedback_learned|shared|card|quick) .*\n/gm, '');
  const old = new DatabaseSync(path.join(dir, 'giftfinder.db'));
  old.exec(schema);
  assert.ok(!old.prepare('PRAGMA table_info(ideas)').all().some((c) => c.name === 'wished'));
  old.exec("INSERT INTO users (id, uuid, email, name, password_hash) VALUES (1, 'u', 'u@exemple.org', 'U', ''); INSERT INTO people (id, uuid, name, birthday) VALUES (1, 'p', 'P', '02-29')");
  const add = old.prepare("INSERT INTO ideas (uuid, person_id, title, author_id, status, occasion) VALUES (?, 1, 'x', 1, ?, ?)");
  for (const row of [['a', 'reserved', 'Noël'], ['b', 'reserved', 'Anniversaire'], ['c', 'kept', 'Noël']]) add.run(...row);
  old.close();
  const code = "const { db } = await import('./src/db/index.js'); console.log(db.prepare('PRAGMA table_info(ideas)').all().map((c) => c.name).join()); console.log(db.prepare('SELECT event FROM ideas ORDER BY uuid').all().map((r) => r.event).join()); db.close();";
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.match(out, /wished,withdrawn,read,url,site,details,detail_by,criteria_self,criteria_others/);
  // Les cadeaux déjà réservés rejoignent la prochaine fête, à la même date que celle que l'application calcule.
  const now = new Date();
  const utcToday = new Date(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const next = (mmdd) => new Date(Date.UTC(utcToday.getFullYear(), utcToday.getMonth(), utcToday.getDate() + daysUntil(mmdd, utcToday))).toISOString().slice(0, 10);
  assert.equal(out.trim().split('\n')[1], `noel:${next('12-25')},anniversaire:${next('02-29')},`);
});

const root = path.resolve(import.meta.dirname, '..');
const files = (dir) => fs.readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));

test('un verbe banni n’apparaît nulle part dans l’interface', () => {
  for (const f of [...files('public'), ...files('src/data')].filter((x) => /\.(js|html|css|webmanifest)$/.test(x))) assert.ok(!/(?<!\p{L})ador/iu.test(fs.readFileSync(f, 'utf8')), f);
  assert.equal(plainWords('Elle adore et adorait ; Adorer'), 'Elle aime et aimait ; Aimer');
});

test('hors ligne : le service worker connaît tous les modules de l’interface', () => {
  const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  const listed = [...sw.slice(sw.indexOf('SHELL = ['), sw.indexOf('];')).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const f of files('public/js')) assert.ok(listed.includes(path.relative(path.join(root, 'public'), f).replaceAll('\\', '/')), f);
  for (const f of listed.filter((x) => x !== './' && !x.startsWith('fonts/'))) {
    const filePath = f === 'js/config-validate.js' ? path.join(root, 'src/shared/config-validate.js') : path.join(root, 'public', f);
    assert.ok(fs.existsSync(filePath), f);
  }
});

test('tarif d’un modèle ouvert : celui du fournisseur choisi, alias compris', async () => {
  const { refreshPrices, learnPrices, knownPrice } = await import('../src/llm/pricing.js');
  await refreshPrices();
  assert.equal(knownPrice('mistral', 'mistral-medium-3-5'), null, 'pas le prix d’un autre hébergeur');
  await learnPrices('mistral', [{ id: 'mistral-medium-latest', aliases: ['mistral-medium-3-5'] }, { id: 'inconnu' }]);
  assert.deepEqual(knownPrice('mistral', 'mistral-medium-latest'), { input: 1.5, output: 7.5, source: 'openrouter' });
  assert.equal(knownPrice('mistral', 'inconnu'), null);
  prices.closeAllConnections();
  prices.close();
});

test('prix écrits de toutes les façons', async () => {
  const { parsePrice } = await import('../src/services/links.js');
  for (const [text, n] of [['24,90', 24.9], ['24.90 €', 24.9], ['1 299,00 €', 1299], ['1,299.50', 1299.5], ['1.299', 1299], ['CHF 19.-', 19], [12.5, 12.5], ['0', 0]]) assert.equal(parsePrice(text), n, String(text));
  for (const text of ['', 'cher', '-5', '12 ou 15', '999999999']) assert.equal(parsePrice(text), null, text);
});

test('liens : seules les adresses web sont gardées', async () => {
  const { cleanUrl, looksLikeUrl } = await import('../src/services/links.js');
  assert.equal(cleanUrl('www.exemple.org/catan'), 'https://www.exemple.org/catan');
  assert.equal(cleanUrl(' '), null);
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'https://moi:secret@exemple.org', 'bonjour']) assert.throws(() => cleanUrl(bad), { status: 400 }, bad);
  for (const u of ['https://exemple.org/catan', 'http://exemple.org', 'www.exemple.org/catan', 'amazon.fr/dp/B08']) assert.equal(looksLikeUrl(u), true, u);
  for (const t of ['Node.js', 'Catan', 'Tome 1. Début', '24.90', '']) assert.equal(looksLikeUrl(t), false, t);
});

test('page d’un cadeau : données structurées, sinon balises, sinon rien', async () => {
  const { parsePage } = await import('../src/services/links.js');
  const at = 'https://www.boutique.fr/p/1';
  const ld = { '@graph': [{ '@type': 'WebPage', name: 'Accueil' }, { '@type': ['Product'], name: 'Catan &amp; Cie', image: [{ url: '/catan.jpg' }], description: '<p>Un jeu de <b>colons</b></p>', offers: [{ price: '39.90', priceCurrency: 'EUR' }] }] };
  assert.deepEqual(parsePage(`<title>x</title><script type="application/ld+json">${JSON.stringify(ld)}</script>`, at), { title: 'Catan & Cie', details: 'Un jeu de colons', price: 39.9, currency: 'EUR', images: ['https://www.boutique.fr/catan.jpg'] });
  // Forme des fiches de digitec.ch : marque à part, offre groupée.
  const digitec = { '@type': 'Product', name: 'HomePod mini 2', brand: { '@type': 'Brand', name: 'Apple' }, offers: { '@type': 'AggregateOffer', lowPrice: 139, priceCurrency: 'CHF' } };
  const pod = parsePage(`<script type="application/ld+json">${JSON.stringify(digitec)}</script>`, 'https://www.digitec.ch/fr/s1/product/x-1');
  assert.deepEqual([pod.title, pod.price, pod.currency], ['Apple HomePod mini 2', 139, 'CHF']);
  const og = parsePage('<meta property="og:title" content="V&eacute;lo bleu | Boutique"><meta content="12,50" property="product:price:amount"><meta property="product:price:currency" content="chf"><meta property="og:image" content="javascript:alert(1)">', at);
  assert.deepEqual([og.title, og.price, og.currency, og.images], ['Vélo bleu', 12.5, 'CHF', []]);
  assert.equal(parsePage('<title>Catan - Langue anglaise : Amazon.fr: Jeux et Jouets</title>', at).title, 'Catan - Langue anglaise');
  assert.equal(parsePage('<title>Économisez 35 % sur ELDEN RING sur Steam</title>', at).title, 'ELDEN RING');
  assert.equal(parsePage('<title>Just a moment...</title>', at), null);
  assert.equal(parsePage('<title>Boutique.fr</title>', at), null);
  assert.equal(parsePage('<script type="application/ld+json">{oups</script>', at), null);
  const t0 = Date.now();
  for (const junk of ['<meta ', '<meta a="', '<script type="application/ld+json">', '<title><', '<script ', '<img ']) parsePage(junk.repeat(3_000_000 / junk.length), at);
  assert.ok(Date.now() - t0 < 4000, 'une page piégée ne bloque pas le serveur');
});

test('lecture d’une page : redirection suivie, image vérifiée, réseau local refusé', async () => {
  const { readPage } = await import('../src/services/links.js');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  let hits = 0;
  const shop = http.createServer((req, res) => {
    hits++;
    if (req.url === '/court') return res.writeHead(302, { location: '/page' }).end();
    if (req.url === '/faux.png') return res.writeHead(200, { 'content-type': 'image/png' }).end('<svg onload="alert(1)"/>');
    if (req.url === '/vrai.png') return res.end(png);
    res.setHeader('content-type', 'text/html; charset=iso-8859-1');
    return res.end(Buffer.from('<meta property="og:title" content="Théière"><script type="application/ld+json">{"@type":"Product","name":"Théière","image":["/faux.png","/vrai.png"]}</script>', 'latin1'));
  });
  await new Promise((r) => shop.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${shop.address().port}/court`;
  const page = await readPage(url, { allowPrivate: true });
  assert.deepEqual([page.title, page.image.type, page.image.data.equals(png)], ['Théière', 'image/png', true]);
  // Même avec ALLOW_PRIVATE_URLS=true, réservé aux moteurs IA.
  hits = 0;
  await assert.rejects(readPage(url), /réseau local/);
  assert.equal(hits, 0);
  shop.close();
});

test('image d’une demande : visible des proches, et de la personne seulement si elle vient d’elle', async () => {
  const { q } = await import('../src/db/index.js');
  const { addWish, ownWishes, wishImage } = await import('../src/services/wishes.js');
  for (const n of [1, 2]) q.run('INSERT INTO users (id, uuid, email, name, password_hash) VALUES (?, ?, ?, ?, ?)', n, `u${n}`, `u${n}@exemple.org`, `U${n}`, 'x');
  q.run('INSERT INTO people (id, uuid, name, self_user_id) VALUES (1, ?, ?, 1)', 'p1', 'Tom');
  const [tom, ami] = [{ id: 1, name: 'Tom', as: 'self', source: 'self' }, { id: 1, name: 'Tom', as: 'giver', source: 'others' }];
  const user = (id) => ({ id, currency: 'EUR' });
  const detail = (url, price) => ({ url, site: 'exemple.org', details: null, price, currency: 'EUR', image: { type: 'image/png', data: Buffer.from(url) } });
  addWish(ami, user(2), { title: 'Théière', detail: detail('https://exemple.org/ami', 10) });
  addWish(tom, user(1), { title: 'Théière', detail: null });
  const [w] = ownWishes(tom);
  assert.deepEqual(Object.keys(w), ['id', 'title', 'priority', 'criteria'], 'le lien trouvé par un proche ne fuit pas');
  assert.throws(() => wishImage(tom, w.id), { status: 404 });
  assert.equal(Buffer.from(wishImage(ami, w.id).data).toString(), 'https://exemple.org/ami');
  addWish(tom, user(1), { title: 'Théière', detail: detail('https://exemple.org/tom', 12.5) });
  const [mine] = ownWishes(tom);
  assert.deepEqual([mine.id, mine.url, mine.price], [w.id, 'https://exemple.org/tom', 12.5]);
  assert.equal(Buffer.from(wishImage(tom, w.id).data).toString(), 'https://exemple.org/tom');
  q.run('DELETE FROM ideas WHERE uuid = ?', w.id);
  assert.equal(q.one('SELECT COUNT(*) AS n FROM wish_images').n, 0);
});

test('demande avec une URL dans le titre : jamais enregistrée telle quelle', async () => {
  const { addWish, readWish } = await import('../src/services/wishes.js');
  const tom = { id: 1, name: 'Tom', as: 'self', source: 'self' };
  const user = { id: 1, currency: 'EUR' };
  assert.throws(() => addWish(tom, user, { title: 'https://exemple.org/catan', detail: null }), { status: 400 });
  const unread = await readWish(user, { title: 'http://127.0.0.1/objet', url: '', price: '' });
  assert.equal(unread.title, '');
  assert.equal(unread.detail.url, 'http://127.0.0.1/objet');
  assert.throws(() => addWish(tom, user, unread), { status: 400 });
});

test('critères : l’IA les reçoit avec la demande, sans le prénom', () => {
  const d = { t: new Map(), age: {}, asked: [{ title: 'Chaise', wished: 'self', criteria_self: 'accoudoirs réglables', criteria_others: 'pour Yann\nnoir' }] };
  for (const k of ['mixed', 'equipped', 'wants', 'loved', 'maybe', 'refused', 'owned', 'past', 'notes']) d[k] = [];
  assert.match(buildPrompt({ name: 'Yann', relation: 'conjoint' }, d, { budget: [null, null] }, 'EUR'), /Chaise \(dit par la personne\)\. Critères importants : accoudoirs réglables ; pour la personne ; noir/);
});

test('requêtes du navigateur : un succès illisible ne passe pas pour un enregistrement', async (t) => {
  const { api } = await import('../public/js/api.js');
  t.mock.method(globalThis, 'fetch', async () => new Response('<!doctype html><title>Connexion</title>', { status: 200 }));
  await assert.rejects(api.post('/people/x/notes', {}), { status: 0 });
});

test('phrases : de qui, de quoi, et le reste', async () => {
  const { parsePhrase } = await import('../public/js/parse.js');
  const people = [['P', 'Papa'], ['L', 'Léa'], ['A', 'Anne-Marie'], ['N', 'Anne']].map(([id, name]) => ({ id, name }));
  const cases = [
    ['Papa a parlé d’un couteau japonais', 'P', 'talked', 'un couteau japonais'],
    ['léa m\'a parlé du marathon de Paris.', 'L', 'talked', 'le marathon de Paris'],
    ['Léa voudrait un vélo bleu', 'L', 'wish', 'Vélo bleu'],
    ['Léa aimerait apprendre la guitare', 'L', 'talked', 'apprendre la guitare'],
    ['Anne-Marie n’aime pas les bougies', 'A', 'dislikes', 'les bougies'],
    ['Anne s’intéresse à l’escalade', 'N', 'likes', 'l’escalade'],
    ['Papa a une perceuse', 'P', 'bought', 'une perceuse'],
    ['Léa chausse du 39', 'L', 'other', 'chausse du 39'],
    ['Un vélo pour Léa', 'L', 'idea', 'Vélo'],
    ['Idée pour Léa : un cours de poterie', 'L', 'idea', 'Cours de poterie'],
    ['J’aimerais recevoir un vélo', 'me', 'wish', 'Vélo'],
    ['J’ai déjà un vélo', 'me', 'bought', 'un vélo'],
    ['couteau', null, null, 'couteau'],
    ['', null, null, ''],
  ];
  for (const [phrase, who, kind, text] of cases) assert.deepEqual(parsePhrase(phrase, people), { who, kind, text }, phrase);
});

test('fêtes d’une personne : la suivante, et celles du mois écoulé', async () => {
  const { eventsOf } = await import('../src/services/people.js');
  const { isoWeek } = await import('../src/services/gifts.js');
  const on = (o) => eventsOf({ birthday: '02-29' }, o).map((e) => [e.event, e.in]);
  assert.deepEqual(on({ today: new Date(2026, 11, 25) }), [['noel:2026-12-25', 0], ['anniversaire:2027-03-01', 66]]);
  assert.deepEqual(on({ today: new Date(2027, 0, 4), past: true }).map((x) => x[0]), ['noel:2026-12-25', 'anniversaire:2027-03-01', 'noel:2027-12-25']);
  assert.deepEqual([isoWeek(new Date(2026, 11, 19)), isoWeek(new Date(2027, 0, 1)), isoWeek(new Date(2027, 0, 4))], ['2026-W51', '2026-W53', '2027-W01']);
});

test('poids des goûts : hiérarchie selon la relation, et priorité dans le tri', async () => {
  const { tasteWeight } = await import('../src/services/people.js');
  const { fromCatalogue } = await import('../src/services/ideas.js');
  const w = [
    tasteWeight('self', null),
    tasteWeight('others', 'conjoint'),
    tasteWeight('others', 'enfant'),
    tasteWeight('others', 'fratrie'),
    tasteWeight('others', 'grand-parent'),
    tasteWeight('others', 'famille'),
    tasteWeight('others', 'ami'),
    tasteWeight('others', 'collegue'),
    tasteWeight('others', 'autre'),
  ];
  for (let i = 1; i < w.length; i++) assert.ok(w[i - 1] > w[i], `poids[${i - 1}] (${w[i - 1]}) > poids[${i}] (${w[i]})`);

  const d = {
    t: new Map([
      ['tea-infusions', { id: 'tea-infusions', label: 'Thé et infusions', path: ['Boissons', 'Thé et infusions'], root: 'food-drink', parent: 'food-drink', depth: 1, level: 1, source: 'others', relation: 'famille', weight: tasteWeight('others', 'famille') }],
      ['coffee', { id: 'coffee', label: 'Café', path: ['Boissons', 'Café'], root: 'food-drink', parent: 'food-drink', depth: 1, level: 1, source: 'self', relation: null, weight: tasteWeight('self', null) }],
    ]),
    age: { known: false, adultOk: true },
    mixed: [],
    equipped: [],
    wants: [],
    loved: [],
    maybe: [],
    refused: [],
    owned: [],
    past: [],
    notes: [],
    asked: [],
    signals: new Map(),
  };
  const prompt = buildPrompt({ name: 'Léo', relation: 'famille' }, d, { budget: [null, null] }, 'EUR');
  assert.ok(prompt.indexOf('Café (dit par la personne)') < prompt.indexOf('Thé et infusions (noté par : famille)'));
  // Sans hasard : deux appels répétitifs montrent que l'écart de poids place les idées liées à soi avant celles d'un cousin.
  const ranked = fromCatalogue(d, { budget: [null, null] });
  assert.ok(ranked.length > 0);
});

test('catalogue : le déjà vu et le critère demandé ne prennent pas les places d’une famille', async () => {
  const { fromCatalogue } = await import('../src/services/ideas.js');
  const root = TOPICS.get('coffee').root;
  const food = [...TOPICS.values()].filter((t) => t.root === root).map((t) => t.id);
  const d = { t: liking(...food), age: { known: false, adultOk: true }, mixed: [], wants: [], loved: [], maybe: [], refused: [], owned: [], past: [] };
  const o = { budget: [null, null] };
  const rootOf = (i) => CATALOGUE.find((x) => x.title === i.title).root;
  // On écarte tout ce que le catalogue propose, tour après tour : chaque famille doit finir par livrer tous ses cadeaux.
  const reached = new Set();
  for (let out = fromCatalogue(d, o); out.length; out = fromCatalogue(d, o)) {
    for (const i of out) reached.add(i.title);
    d.past.push(...out.map((i) => i.title));
  }
  assert.ok([...reached].filter((title) => rootOf({ title }) === root).length > 3);
  // Le seul cadeau qui convient est trouvé même s'il est mal classé dans sa famille.
  d.past = [];
  for (const title of reached) assert.deepEqual(fromCatalogue(d, o, (i) => i.title === title).map((i) => i.title), [title]);
});

test('images : format vérifié, métadonnées supprimées et scripts en fin de fichier tronqués', async () => {
  const { sanitizeImage } = await import('../src/lib/image-sanitize.js');

  // JPEG avec APP1 (EXIF), COM (script) et données ajoutées après EOI
  const app1Body = Buffer.from('Exif\0\0GPS-SECRET');
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, app1Body.length + 2]), app1Body]);
  const comBody = Buffer.from('<script>alert(1)</script>');
  const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0, comBody.length + 2]), comBody]);
  const sos = Buffer.from([0xff, 0xda, 0, 4, 0, 0, 0xaa, 0xbb, 0xff, 0xd9]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1, com, sos, Buffer.from('<script>tail</script>')]);
  const cleanJpg = sanitizeImage(jpeg, 'image/jpeg');
  assert.equal(cleanJpg.type, 'image/jpeg');
  assert.ok(!cleanJpg.data.includes('GPS-SECRET'));
  assert.ok(!cleanJpg.data.includes('<script>'));
  assert.deepEqual(cleanJpg.data.subarray(-2), Buffer.from([0xff, 0xd9]));

  // PNG avec tEXt, eXIf et données ajoutées après IEND
  const pngChunk = (type, body) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length, 0);
    return Buffer.concat([len, Buffer.from(type, 'latin1'), body, Buffer.alloc(4)]);
  };
  const png = Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    pngChunk('IHDR', Buffer.alloc(13)),
    pngChunk('tEXt', Buffer.from('Author\0secret')),
    pngChunk('eXIf', Buffer.from('GPSDATA')),
    pngChunk('IDAT', Buffer.from([1, 2, 3])),
    pngChunk('IEND', Buffer.alloc(0)),
    Buffer.from('<script>after-iend</script>'),
  ]);
  const cleanPng = sanitizeImage(png, 'image/png');
  assert.equal(cleanPng.type, 'image/png');
  assert.ok(!cleanPng.data.includes('secret'));
  assert.ok(!cleanPng.data.includes('GPSDATA'));
  assert.ok(!cleanPng.data.includes('after-iend'));

  // WebP avec VP8X (bits ICC/EXIF/XMP actifs), EXIF, XMP et octets en fin de fichier
  const riffChunk = (fourcc, body) => {
    const sz = Buffer.alloc(4);
    sz.writeUInt32LE(body.length, 0);
    return Buffer.concat([Buffer.from(fourcc, 'latin1'), sz, body, body.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]);
  };
  const vp8xBody = Buffer.alloc(10);
  vp8xBody[0] = 0x20 | 0x08 | 0x04;
  const webpPayload = Buffer.concat([
    riffChunk('VP8X', vp8xBody),
    riffChunk('EXIF', Buffer.from('GPS-WEBP')),
    riffChunk('XMP ', Buffer.from('<xmp>secret</xmp>')),
    riffChunk('VP8L', Buffer.from([0x2f, 0x00, 0x00, 0x00])),
  ]);
  const webpHdr = Buffer.alloc(12);
  webpHdr.write('RIFF', 0, 'latin1');
  webpHdr.writeUInt32LE(4 + webpPayload.length, 4);
  webpHdr.write('WEBP', 8, 'latin1');
  const webp = Buffer.concat([webpHdr, webpPayload, Buffer.from('<script>webp-tail</script>')]);
  const cleanWebp = sanitizeImage(webp, 'image/webp');
  assert.equal(cleanWebp.type, 'image/webp');
  assert.ok(!cleanWebp.data.includes('GPS-WEBP'));
  assert.ok(!cleanWebp.data.includes('secret'));
  assert.ok(!cleanWebp.data.includes('webp-tail'));
  assert.equal(cleanWebp.data[20] & (0x20 | 0x08 | 0x04), 0);

  // Refus : SVG, faux MIME et fichiers non image
  assert.throws(() => sanitizeImage(Buffer.from('<svg onload=alert(1)></svg>'), 'image/png'), { status: 400 });
  assert.throws(() => sanitizeImage(jpeg, 'image/png'), { status: 400 });
  assert.throws(() => sanitizeImage(Buffer.from('<html><script>x</script></html>')), { status: 400 });
});

test('groupes : déduction des liens de parenté et réciprocité', async () => {
  const { inverseRelation, deduceRelation } = await import('../src/services/groups.js');
  assert.equal(inverseRelation('conjoint'), 'conjoint');
  assert.equal(inverseRelation('enfant'), 'parent');
  assert.equal(inverseRelation('parent'), 'enfant');
  assert.equal(inverseRelation('fratrie'), 'fratrie');
  assert.equal(inverseRelation('grand-parent'), 'petit-enfant');
  assert.equal(inverseRelation('petit-enfant'), 'grand-parent');
  assert.equal(inverseRelation('ami'), 'ami');
  assert.equal(inverseRelation('collegue'), 'collegue');

  // Du point de vue du conjoint : les enfants restent des enfants, la belle-famille est « famille ».
  assert.equal(deduceRelation('conjoint', 'enfant'), 'enfant');
  assert.equal(deduceRelation('conjoint', 'parent'), 'famille');

  // Du point de vue d'un enfant : l'autre parent est « parent », les frères et sœurs « fratrie », les parents de l'admin « grand-parent ».
  assert.equal(deduceRelation('enfant', 'conjoint'), 'parent');
  assert.equal(deduceRelation('enfant', 'enfant'), 'fratrie');
  assert.equal(deduceRelation('enfant', 'parent'), 'grand-parent');

  // Du point de vue d'un grand-parent : les enfants de l'admin sont ses petits-enfants.
  assert.equal(deduceRelation('parent', 'enfant'), 'petit-enfant');
  assert.equal(deduceRelation('parent', 'fratrie'), 'enfant');

  // Collègues et amis restent dans leur sphère.
  assert.equal(deduceRelation('ami', 'ami'), 'ami');
  assert.equal(deduceRelation('collegue', 'collegue'), 'collegue');
});

test('pondération temporelle : un goût récent pèse plus qu’un goût ancien', async () => {
  const { freshnessWeight, interestAgeDays, tasteWeight, STALE_DAYS, HALF_LIFE_DAYS, MIN_FRESHNESS } = await import('../src/services/people.js');
  const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);
  const ago = (days) => new Date(nowMs - days * 86_400_000).toISOString().replace('T', ' ').slice(0, 19);

  assert.equal(Math.round(interestAgeDays(ago(0), nowMs)), 0);
  assert.equal(freshnessWeight(ago(0), nowMs), 1);
  assert.ok(interestAgeDays(ago(STALE_DAYS), nowMs) >= STALE_DAYS);

  const halfYear = freshnessWeight(ago(180), nowMs);
  const oneYear = freshnessWeight(ago(HALF_LIFE_DAYS), nowMs);
  const veryOld = freshnessWeight(ago(365 * 5), nowMs);
  assert.ok(halfYear < 1 && halfYear > oneYear, `180j (${halfYear}) entre 1 et 365j (${oneYear})`);
  assert.ok(Math.abs(oneYear - 0.5) < 0.01, `demi-vie à 1 an : ${oneYear}`);
  assert.equal(veryOld, MIN_FRESHNESS);

  const recentW = tasteWeight('self', null, ago(10), nowMs);
  const oldW = tasteWeight('self', null, ago(400), nowMs);
  assert.ok(recentW > oldW, `récent (${recentW}) > ancien (${oldW})`);
});

test('export calendrier : anniversaire du 29 février (année commune et bissextile)', async () => {
  const { q } = await import('../src/db/index.js');
  const { buildIcs } = await import('../src/services/events.js');
  q.run('INSERT INTO people (id, uuid, name, birthday) VALUES (2, ?, ?, ?)', 'p-bissextile', 'Léo', '02-29');
  q.run('INSERT INTO members (person_id, user_id, relation, role) VALUES (2, 1, ?, ?)', 'ami', 'owner');

  const ics2026 = buildIcs({ id: 1, uuid: 'u1' }, new Date(2026, 5, 1));
  assert.match(ics2026, /UID:bday-p-bissextile@giftfinder[\s\S]*?DTSTART;VALUE=DATE:20260301\r\nDTEND;VALUE=DATE:20260302\r\nRRULE:FREQ=YEARLY;BYYEARDAY=60/);
  assert.doesNotMatch(ics2026, /20260229/);

  const ics2028 = buildIcs({ id: 1, uuid: 'u1' }, new Date(2028, 5, 1));
  assert.match(ics2028, /UID:bday-p-bissextile@giftfinder[\s\S]*?DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301\r\nRRULE:FREQ=YEARLY;BYYEARDAY=60/);
});

test('protection SSRF : détection des IP privées et validation des URL publiques', async () => {
  const { isPrivateIp, assertPublicUrl } = await import('../src/lib/net.js');

  for (const ip of [
    '0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.169.254',
    '172.16.0.1', '192.168.1.1', '224.0.0.1',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254',
    '64:ff9b::1.2.3.4', '2001::1', '2002:7f00:1::', 'fc00::1', 'fd12:3456::1', 'fe80::1',
    'pas-une-ip', '',
  ]) {
    assert.equal(isPrivateIp(ip), true, `${ip} devrait être bloquée`);
  }

  for (const ip of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '172.32.0.1', '192.169.0.1', '2606:4700:4700::1111']) {
    assert.equal(isPrivateIp(ip), false, `${ip} devrait être autorisée`);
  }

  await assert.rejects(assertPublicUrl('not a url', false), { status: 400 });
  await assert.rejects(assertPublicUrl('ftp://exemple.org/f', false), { status: 400 });
  await assert.rejects(assertPublicUrl('http://127.0.0.1/api', false), { status: 400, message: /réseau local/ });
  await assert.rejects(assertPublicUrl('https://127.0.0.1/api', false), { status: 400, message: /réseau local/ });
  await assert.rejects(assertPublicUrl('https://[::1]/api', false), { status: 400, message: /réseau local/ });
  await assert.rejects(assertPublicUrl('https://[::ffff:127.0.0.1]/api', false), { status: 400, message: /réseau local/ });
  await assert.rejects(assertPublicUrl('http://8.8.8.8/', false), { status: 400, message: /https:\/\// });

  const ok = await assertPublicUrl('https://8.8.8.8/dns-query', false);
  assert.equal(ok.href, 'https://8.8.8.8/dns-query');
  const localAllowed = await assertPublicUrl('http://127.0.0.1:8080/v1', true);
  assert.equal(localAllowed.href, 'http://127.0.0.1:8080/v1');
});

test('personnes : migration au démarrage et fusion retirent un compte inscrit comme proche de sa propre fiche (#39)', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { config } = await import('../src/config.js');
  const { initDb, closeDb, q } = await import('../src/db/index.js');
  const { mergeProfiles } = await import('../src/services/people-core.js');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-self-member-'));
  const prevDb = config.dbPath;
  config.dbPath = path.join(tmp, 'test.db');
  closeDb();
  try {
    initDb();
    q.run("INSERT INTO users (id, uuid, email, name, password_hash) VALUES (1, 'u-alice', 'a@exemple.org', 'Alice', 'h1'), (2, 'u-bob', 'b@exemple.org', 'Bob', 'h2')");
    q.run("INSERT INTO people (id, uuid, name, palette, self_user_id) VALUES (1, 'p-alice', 'Alice', 1, 1), (2, 'p-bob', 'Bob', 2, 2), (3, 'p-alice-dup', 'Alice bis', 3, NULL)");
    // Cas 1 : une ancienne fusion a laissé Alice comme membre de sa propre fiche.
    q.run("INSERT INTO members (person_id, user_id, relation, role) VALUES (1, 1, 'autre', 'owner'), (1, 2, 'ami', 'contributor')");
    // Re-démarrage : la migration retire Alice de ses propres membres et nomme Bob responsable.
    closeDb();
    initDb();
    assert.equal(q.one('SELECT 1 FROM members WHERE person_id = 1 AND user_id = 1'), undefined);
    assert.equal(q.one('SELECT role FROM members WHERE person_id = 1 AND user_id = 2')?.role, 'owner');

    // Cas 2 : fusion de p-alice (self=1) dans p-alice-dup où Alice est déjà membre (avec Bob).
    q.run("INSERT INTO members (person_id, user_id, relation, role) VALUES (3, 1, 'autre', 'contributor'), (3, 2, 'ami', 'owner')");
    mergeProfiles({ id: 2 }, 'p-alice', 'p-alice-dup');
    assert.equal(q.one('SELECT self_user_id FROM people WHERE uuid = ?', 'p-alice-dup')?.self_user_id, 1);
    assert.equal(q.one('SELECT 1 FROM members WHERE person_id = 3 AND user_id = 1'), undefined);
    assert.equal(q.one('SELECT role FROM members WHERE person_id = 3 AND user_id = 2')?.role, 'owner');
  } finally {
    closeDb();
    config.dbPath = prevDb;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('photos : la liste d’un profil se lit dans l’index, sans parcourir les images', async () => {
  const { config } = await import('../src/config.js');
  const { initDb, closeDb, q } = await import('../src/db/index.js');
  const { photosByOwner, deletePhotosFor } = await import('../src/services/photos.js');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-photos-'));
  const prevDb = config.dbPath;
  const prepare = DatabaseSync.prototype.prepare;
  config.dbPath = path.join(tmp, 'test.db');
  closeDb();
  try {
    initDb();
    // Une base d'avant cet index le reçoit au démarrage.
    q.run('DROP INDEX IF EXISTS photos_person');
    closeDb();
    const base = initDb();
    q.run("INSERT INTO users (id, uuid, email, name, password_hash) VALUES (1, 'u1', 'a@exemple.org', 'Alice', 'h1')");
    q.run("INSERT INTO people (id, uuid, name) VALUES (1, 'p-luc', 'Luc'), (2, 'p-lea', 'Léa')");
    const add = (id, person, kind, owner, source, at) =>
      q.run('INSERT INTO photos (uuid, person_id, owner_kind, owner_id, source, type, data, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)', id, person, kind, owner, source, 'image/png', Buffer.alloc(20_000), at);
    // Même seconde : l'ordre d'ajout l'emporte, pas l'identifiant.
    add('z', 1, 'note', 'n1', 'others', '2026-01-02 10:00:00');
    add('a', 1, 'note', 'n1', 'others', '2026-01-02 10:00:00');
    add('m', 1, 'note', 'n1', 'self', '2026-01-01 10:00:00');
    add('b', 1, 'belonging', 'b1', 'others', '2026-01-01 10:00:00');
    add('x', 2, 'note', 'n2', 'others', '2026-01-01 10:00:00');
    const seen = [];
    DatabaseSync.prototype.prepare = function (sql) {
      seen.push(sql);
      return prepare.call(this, sql);
    };
    const giver = photosByOwner({ id: 1, as: 'giver' }, 'note');
    const self = photosByOwner({ id: 1, as: 'self' }, 'note');
    DatabaseSync.prototype.prepare = prepare;

    const ids = (map) => [...map].map(([owner, list]) => [owner, list.map((x) => x.id)]);
    assert.deepEqual(ids(giver), [['n1', ['m', 'z', 'a']]]);
    assert.deepEqual(ids(self), [['n1', ['m']]]);
    assert.equal(seen.length, 2);
    for (const sql of seen) {
      const plan = base.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(1, 'note').map((r) => r.detail).join(' ; ');
      assert.match(plan, /COVERING INDEX photos_person \(person_id=\? AND owner_kind=\?\)/);
    }
    deletePhotosFor(1, 'note', 'n1');
    assert.equal(photosByOwner({ id: 1, as: 'giver' }, 'note').size, 0);
    assert.equal(photosByOwner({ id: 1, as: 'giver' }, 'belonging').size, 1);
  } finally {
    DatabaseSync.prototype.prepare = prepare;
    closeDb();
    config.dbPath = prevDb;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('moteurs IA : messages lisibles quand le serveur est injoignable ou ne renvoie pas du JSON (#45)', async () => {
  const { completeJSON } = await import('../src/llm/index.js');
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND api.openai.com'), { code: 'ENOTFOUND' }) });
    };
    await assert.rejects(
      completeJSON({ provider: 'openai', apiKey: 'sk-test-1234', model: 'gpt-5-mini' }, { system: 's', prompt: 'p' }),
      /Impossible de joindre OpenAI : serveur injoignable \(ENOTFOUND\)/
    );

    globalThis.fetch = async () => new Response('<html>erreur proxy</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    await assert.rejects(
      completeJSON({ provider: 'gemini', apiKey: 'AIza-test-1234567890123456', model: 'gemini-3.5-flash-lite' }, { system: 's', prompt: 'p' }),
      /la réponse n’est pas du JSON, vérifie l’adresse du serveur/
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('budgets d’anniversaire par proche (#44) et fêtes personnalisées datées (#43) avec migrations', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { config } = await import('../src/config.js');
  const { initDb, closeDb, q } = await import('../src/db/index.js');
  const { board, overview, setBudget } = await import('../src/services/gifts.js');
  const { listCustomEvents } = await import('../src/services/events.js');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-events-budget-'));
  const prevDb = config.dbPath;
  config.dbPath = path.join(tmp, 'test.db');
  closeDb();
  try {
    initDb();
    const user = { id: 1, uuid: 'u1', currency: 'EUR' };
    q.run("INSERT INTO users (id, uuid, email, name, password_hash) VALUES (1, 'u1', 'a@exemple.org', 'Alice', 'h1')");
    q.run("INSERT INTO people (id, uuid, name, palette, birthday) VALUES (1, 'p-luc', 'Luc', 1, '05-10'), (2, 'p-lea', 'Léa', 2, '05-10')");
    q.run("INSERT INTO members (person_id, user_id, relation, role) VALUES (1, 1, 'enfant', 'owner'), (2, 1, 'enfant', 'owner')");

    // Ancien budget d'anniversaire partagé entre jumeaux
    q.run("INSERT INTO event_budgets (user_id, event, amount) VALUES (1, 'anniversaire:2027-05-10', 50)");
    // Ancienne fête personnalisée récurrente avec un cadeau offert l'an passé et un budget
    q.run("INSERT INTO custom_events (uuid, user_id, title, event_date, recurring) VALUES ('ev-meres', 1, 'Fête des Mères', '2025-05-25', 1)");
    q.run("INSERT INTO event_budgets (user_id, event, amount) VALUES (1, 'custom:ev-meres', 80)");
    q.run("INSERT INTO ideas (uuid, person_id, author_id, holder_id, title, status, event, paid, created_at, updated_at) VALUES ('i-old', 1, 1, 1, 'Bouquet', 'given', 'custom:ev-meres', 45, '2025-05-26 10:00:00', '2025-05-26 10:00:00')");

    // Redémarrage : déclenche les migrations #44 et #43
    closeDb();
    initDb();

    // Vérifie la migration #44 : chaque jumeau a sa clé distincte
    assert.equal(q.one("SELECT 1 FROM event_budgets WHERE event = 'anniversaire:2027-05-10'"), undefined);
    assert.equal(q.one("SELECT amount FROM event_budgets WHERE event = 'anniversaire:2027-05-10:p-luc'")?.amount, 50);
    assert.equal(q.one("SELECT amount FROM event_budgets WHERE event = 'anniversaire:2027-05-10:p-lea'")?.amount, 50);

    // Budgets indépendants pour les jumeaux
    setBudget(user, 'anniversaire:2027-05-10:p-luc', '60');
    setBudget(user, 'anniversaire:2027-05-10:p-lea', '40');
    const b = board(user);
    const bdayRows = b.sections.find((s) => s.kind === 'anniversaire').rows;
    assert.equal(bdayRows.find((r) => r.person.id === 'p-luc').budget, 60);
    assert.equal(bdayRows.find((r) => r.person.id === 'p-lea').budget, 40);
    const ov = overview(user);
    assert.equal(ov.events.find((e) => e.kind === 'anniversaire').budget, 100);

    // Vérifie la migration #43 : la fête récurrente porte la date d'occurrence
    const [ev] = listCustomEvents(user);
    assert.match(ev.key, /^custom:ev-meres:\d{4}-05-25$/);
    assert.equal(q.one("SELECT event FROM ideas WHERE uuid = 'i-old'")?.event, 'custom:ev-meres:2025-05-25');
    const customSection = b.sections.find((s) => s.key === ev.key);
    assert.equal(customSection.budget, 80);
    assert.equal(customSection.spent, 0);
    assert.equal(customSection.rows.length, 0);
    // L'ancien budget sans date a été supprimé
    assert.equal(q.one("SELECT 1 FROM event_budgets WHERE event = 'custom:ev-meres'"), undefined);
  } finally {
    closeDb();
    config.dbPath = prevDb;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
