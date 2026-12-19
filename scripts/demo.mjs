// Démonstration : une base jetable (data-demo/) avec une famille inventée. Aucune clé nécessaire.
//   npm run demo     puis connexion avec demo@exemple.org / papier ciseaux ruban
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'data-demo');
fs.rmSync(dir, { recursive: true, force: true });
Object.assign(process.env, { DATA_DIR: dir, APP_SECRET: process.env.APP_SECRET || 'demo-demo-demo-demo-demo-demo-demo-demo', PORT: process.env.PORT || '3100', ALLOW_PRIVATE_URLS: 'true' });

await import('../src/server.js');
const base = `http://127.0.0.1:${process.env.PORT}/api`;
let cookie = '';
async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-giftfinder': '1', cookie }, body: body && JSON.stringify(body) });
  if (res.headers.getSetCookie().length) cookie = res.headers.getSetCookie()[0].split(';')[0];
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} : ${data.error}`);
  return data;
}
for (let i = 0; ; i++) {
  try {
    await call('GET', '/about');
    break;
  } catch (err) {
    if (i > 40) throw err;
    await new Promise((r) => setTimeout(r, 100));
  }
}

const soon = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(5, 10);
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
await call('POST', '/auth/register', { name: 'Camille', email: 'demo@exemple.org', password: 'papier ciseaux ruban' });

const FAMILY = [
  {
    who: { name: 'Léa', relation: 'conjoint', birthday: soon(38) },
    love: ['poterie', 'vinyles', 'trail'],
    like: ['musique', 'creation', 'sport', 'cuisine', 'nature', 'lecture', 'sorties', 'jazz-et-blues', 'course-et-endurance', 'cafe-specialite', 'cuisine-japonaise', 'plantes-d-interieur', 'polars-et-thrillers', 'japon', 'style-scandinave', 'musees-et-expositions', 'aquarelle', 'randonnee'],
    no: ['maquillage', 'jeux-video'],
    notes: [['bought', 'une platine vinyle d’occasion', 40], ['talked', 'reprendre la poterie à la rentrée', 21], ['likes', 'les estampes japonaises', 6], ['dislikes', 'les bougies et parfums d’intérieur', 3]],
    custom: [['poterie', 'Raku'], ['polars-et-thrillers', 'Fred Vargas']],
  },
  {
    who: { name: 'Hugo', relation: 'enfant', birthday: soon(120) },
    love: ['minecraft', 'construction-en-briques'],
    like: ['jeux-video', 'jeux', 'sciences', 'univers', 'pokemon', 'robots-programmables', 'football', 'chimie-amusante', 'jeux-cooperatifs-sur-canape', 'premiers-romans'],
    no: ['danse'],
    notes: [['bought', 'un robot en briques à motoriser', 60], ['talked', 'construire un volcan qui marche', 4]],
    custom: [],
  },
  { who: { name: 'Papi', relation: 'grand-parent' }, love: ['potager'], like: ['nature', 'petanque', 'histoire', 'vin', 'observer-les-oiseaux', 'belote-tarot-bridge'], no: [], notes: [['bought', 'un sécateur japonais', 90]], custom: [] },
  { who: { name: 'Inès', relation: 'fratrie', birthday: soon(19) }, love: ['k-pop', 'lettrage-et-carnet-creatif'], like: ['musique', 'mode', 'sneakers', 'mangas', 'vernis-et-nail-art', 'photo', 'argentique', 'decorer-sa-chambre', 'streetwear'], no: ['sport'], notes: [['likes', 'la photo argentique', 12]], custom: [] },
  { who: { name: 'Alexandre', relation: 'ami' }, love: [], like: ['cuisine', 'jeux-de-societe'], no: [], notes: [], custom: [] },
];
for (const f of FAMILY) {
  const { person } = await call('POST', '/people', f.who);
  const u = `/people/${person.id}`;
  for (const [list, level] of [[f.like, 1], [f.love, 2], [f.no, -1]]) for (const topic of list) await call('PUT', `${u}/tastes`, { topic, level });
  for (const [parent, label] of f.custom) await call('POST', `${u}/tastes/custom`, { parent, label, level: 2 });
  for (const [kind, text, days] of f.notes) await call('POST', `${u}/notes`, { kind, text, on: ago(days) });
  if (f.who.name === 'Hugo') await call('POST', `${u}/wishes`, { title: 'Minecraft Legends sur Switch', criteria: 'En boîte, pas en téléchargement\nVersion française' });
  if (f.who.name === 'Papi') {
    const { ideas } = await call('POST', `${u}/ideas`, { occasion: 'Noël' });
    await call('PATCH', `${u}/ideas/${ideas[0].id}`, { status: 'reserved' });
    await call('PATCH', `${u}/ideas/${ideas[1].id}`, { status: 'kept' });
  }
}
// De quoi montrer le suivi : un cadeau acheté, un autre offert il y a peu, une question de la semaine, un budget.
const { q } = await import('../src/db/index.js');
const { people } = await call('GET', '/home');
const one = (name) => people.find((p) => p.name === name);
const keep = async (name, title, ...steps) => {
  const u = `/people/${one(name).id}/ideas`;
  const { ideas } = await call('POST', `${u}/own`, { title });
  const { id } = ideas.find((i) => i.title === title);
  for (const body of steps) await call('PATCH', `${u}/${id}`, body);
  return id;
};
await keep('Léa', 'Stage de raku', { status: 'reserved' }, { event: one('Léa').events.find((e) => e.kind === 'noel').event, progress: 'bought', paid: 85 });
const given = await keep('Alexandre', 'Jeu de société coopératif', { status: 'reserved' }, { event: 'autre', status: 'given' });
q.run("UPDATE ideas SET updated_at = datetime('now', '-4 days') WHERE uuid = ?", given);
q.run("UPDATE people SET created_at = datetime('now', '-40 days') WHERE self_user_id IS NULL");
await call('PUT', '/board/budget', { event: one('Léa').events.find((e) => e.kind === 'noel').event, amount: 300 });
console.log('  Compte de démonstration : demo@exemple.org, mot de passe « papier ciseaux ruban ».\n');
