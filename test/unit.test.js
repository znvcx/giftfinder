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
const { keepFresh } = await import('../src/services/ideas.js');

const liking = (...ids) => new Map(ids.map((id) => [id, { ...TOPICS.get(id), id, level: 1 }]));

test('le catalogue ne renvoie qu’à des goûts existants', () => {
  assert.ok(CATALOGUE.length > 100);
  for (const i of CATALOGUE) {
    for (const t of i.topics) assert.ok(TOPICS.has(t), `${i.title} : ${t}`);
    assert.ok(i.minAge <= i.maxAge && i.priceMin <= i.priceMax, i.title);
  }
});

test('l’âge suit les goûts et la correction', () => {
  const child = estimateAge(liking('minecraft', 'pokemon', 'construction-en-briques'), ['enfant']);
  assert.ok(child.known && child.to <= 17, child.label);
  const older = estimateAge(liking('minecraft', 'pokemon', 'construction-en-briques'), ['enfant'], 1);
  assert.ok(older.from > child.from || older.to > child.to);
  assert.equal(estimateAge(new Map()).known, false);
  assert.equal(child.adultOk, false);
  assert.equal(estimateAge(new Map()).adultOk, false, 'sans rien savoir, pas d’alcool');
});

test('les goûts se repèrent dans une phrase', () => {
  assert.deepEqual(spotTopics('les bougies et parfums d’intérieur'), ['bougies-et-parfums-d-interieur']);
  assert.ok(spotTopics('une vieille guitare').includes('guitare-et-ukulele'));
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
  const schema = fs.readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8').replace(/^ {2}(wished|withdrawn|read) .*\n/gm, '');
  const old = new DatabaseSync(path.join(dir, 'giftfinder.db'));
  old.exec(schema);
  assert.ok(!old.prepare('PRAGMA table_info(ideas)').all().some((c) => c.name === 'wished'));
  old.close();
  const code = "const { db } = await import('./src/db/index.js'); console.log(db.prepare('PRAGMA table_info(ideas)').all().map((c) => c.name).join()); db.close();";
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.match(out, /wished,withdrawn,read/);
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
  for (const f of listed.filter((x) => x !== './' && !x.startsWith('fonts/'))) assert.ok(fs.existsSync(path.join(root, 'public', f)), f);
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
