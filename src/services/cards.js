// Réponses aux cartes à trier : données par un compte, ou par la personne elle-même depuis un lien sans compte.
import { q, tx } from '../db/index.js';
import { HttpError, jsonParse } from '../lib/util.js';
import { TOPICS } from '../data/taxonomy.js';
import { ITEM_BY_ID } from '../data/catalogue.js';
import { addBelonging, setTaste } from './learn.js';
import { inferTopics } from './clues.js';

/** Oublie les goûts déduits d'une réponse, sauf ceux qui ont été renforcés ou changés depuis. */
function unlearnCard(p, key) {
  const old = q.one('SELECT learned FROM answers WHERE person_id = ? AND key = ? AND source = ?', p.id, key, p.source);
  for (const id of jsonParse(old?.learned, [])) q.run('DELETE FROM interests WHERE person_id = ? AND topic = ? AND source = ? AND level = 1', p.id, id, p.source);
}

// Les mêmes réponses sur toutes les cartes. like et want : anciens noms de « oui », encore envoyés par une page restée ouverte.
const ALIAS = { like: 'yes', want: 'yes' };
const TOPIC_LEVELS = { love: 2, yes: 1, have: 1, no: -1 };
const ITEM_VALUES = { love: 'want', yes: 'want', depends: 'want', have: 'have', no: 'no' };

function cardOf(p, body) {
  const key = String(body.key || '');
  const topicId = key.startsWith('t:') ? key.slice(2) : null;
  let topic = topicId ? TOPICS.get(topicId) : null;
  if (!topic && topicId?.startsWith('c:')) {
    const custom = q.one('SELECT uuid FROM custom_topics WHERE uuid = ? AND person_id = ? AND source = ?', topicId.slice(2), p.id, p.source);
    if (custom) topic = { id: topicId, custom: true };
  }
  const item = key.startsWith('i:') ? ITEM_BY_ID.get(key.slice(2)) : null;
  if (!topic && !item) throw new HttpError(404, 'Carte inconnue.');
  return { key, topic, item };
}

export function answerCard(p, userId, body) {
  const { key, topic, item } = cardOf(p, body);
  const said = String(body.answer || '');
  const a = Object.hasOwn(ALIAS, said) ? ALIAS[said] : said;
  if (a !== 'skip' && !Object.hasOwn(ITEM_VALUES, a)) throw new HttpError(400, 'Réponse invalide.');
  const save = (value) =>
    q.run(
      `INSERT INTO answers (person_id, key, source, value, nuance, author_id) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (person_id, key, source) DO UPDATE SET value = excluded.value, nuance = excluded.nuance, author_id = excluded.author_id, updated_at = datetime('now')`,
      p.id,
      key,
      p.source,
      value,
      value === 'want' && a !== 'yes' ? a : null,
      userId
    );
  if (a === 'skip') save('skip');
  else if (topic) {
    tx(() => {
      q.run('DELETE FROM answers WHERE person_id = ? AND key = ? AND source = ?', p.id, key, p.source);
      // « Ça dépend » ne dit pas qu'on aime toute la branche : les cartes suivantes demanderont quoi.
      if (a === 'depends') q.run('DELETE FROM interests WHERE person_id = ? AND topic = ? AND source = ?', p.id, topic.id, p.source);
      else setTaste(p, userId, topic.id, TOPIC_LEVELS[a]);
      if (a === 'depends' || a === 'have') save(ITEM_VALUES[a]);
    });
  } else {
    tx(() => {
      unlearnCard(p, key);
      save(ITEM_VALUES[a]);
      // Vouloir ou posséder cet objet dit quelque chose des goûts auxquels il se rattache.
      const learned = a === 'no' || a === 'depends' ? [] : inferTopics(p, userId, item.topics).map((l) => l.id);
      q.run('UPDATE answers SET learned = ? WHERE person_id = ? AND key = ? AND source = ?', JSON.stringify(learned), p.id, key, p.source);
      if (a === 'have') addBelonging(p, userId, item.title, key);
    });
  }
}

/** Annule une réponse : la carte redevient une question. */
export function undoCard(p, body) {
  const { key, topic } = cardOf(p, body);
  tx(() => {
    if (topic) q.run('DELETE FROM interests WHERE person_id = ? AND topic = ? AND source = ?', p.id, topic.id, p.source);
    unlearnCard(p, key);
    q.run('DELETE FROM answers WHERE person_id = ? AND key = ? AND source = ?', p.id, key, p.source);
    q.run('DELETE FROM belongings WHERE person_id = ? AND origin = ? AND source = ?', p.id, key, p.source);
  });
}
