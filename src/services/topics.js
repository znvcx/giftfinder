// L'arbre des goûts, modifié par l'administration. La liste d'origine reste dans le code (src/data/taxonomy.js) ;
// la table topic_edits ne garde que les écarts : goûts ajoutés, renommés, déplacés ou supprimés.
import { q, tx, uuid } from '../db/index.js';
import { HttpError, cleanText, norm } from '../lib/util.js';
import { BUILTIN, PUBLIC_TREE, TOPICS, setTree, slug } from '../data/taxonomy.js';

const MAX_DEPTH = 5;
const reload = () => setTree(q.all('SELECT * FROM topic_edits ORDER BY rowid'));
reload();

/** Applique un changement ; l'arbre en mémoire n'est relu que s'il a réussi. */
function change(fn) {
  const out = tx(fn);
  reload();
  return out;
}

function existing(id) {
  const n = TOPICS.get(String(id));
  if (!n) throw new HttpError(404, 'Cette catégorie n’existe plus.');
  return n;
}
const branch = (n) => [n, ...n.children.flatMap(branch)];
const height = (n) => 1 + Math.max(0, ...n.children.map(height));

/** Vérifie un nom et sa place. parent null : une grande famille. */
function place(label, parentId, self = null) {
  const name = cleanText(label, 60).replace(/\s+/g, ' ');
  if (name.length < 2) throw new HttpError(400, 'Écris au moins deux lettres.');
  const parent = parentId ? existing(parentId) : null;
  if (parent && self && branch(self).includes(parent)) throw new HttpError(400, 'Une catégorie ne peut pas être rangée dans elle-même.');
  if ((parent ? parent.depth + 1 : 0) + (self ? height(self) : 1) > MAX_DEPTH) throw new HttpError(400, `${MAX_DEPTH} niveaux au maximum.`);
  const siblings = parent ? parent.children : [...TOPICS.values()].filter((n) => !n.parent);
  if (siblings.some((n) => n.id !== self?.id && norm(n.label) === norm(name))) throw new HttpError(409, 'Ce nom existe déjà à cet endroit.');
  return { name, parent: parent?.id || null };
}

/** L'arbre et les goûts d'origine supprimés, pour l'administration. */
export function adminTree() {
  const removed = q.all('SELECT id FROM topic_edits WHERE hidden = 1 ORDER BY rowid').filter((r) => BUILTIN.has(r.id) && !TOPICS.has(r.id));
  return { tree: PUBLIC_TREE, removed: removed.map(({ id }) => ({ id, label: BUILTIN.get(id).label })) };
}

export function addTopic(label, parentId) {
  const at = place(label, parentId);
  if (q.one('SELECT COUNT(*) AS n FROM topic_edits WHERE added = 1').n >= 1000) throw new HttpError(400, 'Mille ajouts au maximum.');
  // « x- » : aucun goût ajouté plus tard à la liste d'origine ne prendra cet identifiant.
  const base = `x-${slug(at.name) || 'gout'}`;
  let id = base;
  for (let i = 2; q.one('SELECT 1 FROM topic_edits WHERE id = ?', id); i++) id = `${base}-${i}`;
  change(() => q.run('INSERT INTO topic_edits (id, label, parent, added) VALUES (?, ?, ?, 1)', id, at.name, at.parent));
  return id;
}

export function editTopic(id, label, parentId) {
  const n = existing(id);
  const at = place(label, parentId, n);
  if (n.id === 'autres' && at.parent) throw new HttpError(400, 'Cette famille accueille ce qui n’a pas de place ailleurs : elle ne se déplace pas.');
  const origin = BUILTIN.get(n.id);
  // Un goût d'origine remis à sa place n'est plus un écart.
  const same = origin?.label === at.name;
  const moved = !origin || origin.parent !== at.parent;
  change(() =>
    q.run(
      `INSERT INTO topic_edits (id, label, parent, moved) VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET label = excluded.label, parent = excluded.parent, moved = excluded.moved`,
      n.id, same ? null : at.name, moved ? at.parent : null, moved
    )
  );
}

/**
 * Supprime une catégorie et ce qu'elle contient. Rien de ce qui a été noté dans les profils ne se perd :
 * ces goûts deviennent des précisions de la catégorie au-dessus.
 */
export function removeTopic(id) {
  const n = existing(id);
  if (n.id === 'autres') throw new HttpError(400, 'Cette famille accueille ce qui n’a pas de place ailleurs : elle ne se supprime pas.');
  const home = n.parent || 'autres';
  change(() => {
    const gone = branch(n);
    for (const x of gone) q.run('UPDATE custom_topics SET parent = ? WHERE parent = ?', home, x.id);
    for (const x of gone) {
      for (const i of q.all('SELECT * FROM interests WHERE topic = ?', x.id)) {
        const twin = q
          .all('SELECT c.uuid, c.label FROM custom_topics c JOIN interests i ON i.person_id = c.person_id AND i.source = c.source AND i.topic = \'c:\' || c.uuid WHERE c.person_id = ? AND c.source = ? AND c.parent = ?', i.person_id, i.source, home)
          .some((c) => norm(c.label) === norm(x.label));
        if (twin) {
          q.run('DELETE FROM interests WHERE person_id = ? AND topic = ? AND source = ?', i.person_id, x.id, i.source);
          continue;
        }
        const c = uuid();
        q.run('INSERT INTO custom_topics (uuid, person_id, parent, label, source, author_id, read) VALUES (?, ?, ?, ?, ?, ?, 1)', c, i.person_id, home, x.label, i.source, i.author_id);
        q.run('UPDATE interests SET topic = ? WHERE person_id = ? AND topic = ? AND source = ?', `c:${c}`, i.person_id, x.id, i.source);
      }
      q.run('DELETE FROM answers WHERE key = ?', `t:${x.id}`);
      if (BUILTIN.has(x.id)) q.run('INSERT INTO topic_edits (id, hidden) VALUES (?, 1) ON CONFLICT (id) DO UPDATE SET hidden = 1, label = NULL, parent = NULL, moved = 0', x.id);
      else q.run('DELETE FROM topic_edits WHERE id = ?', x.id);
    }
  });
}

/** Rétablit un goût d'origine, avec ce qu'il contenait et les catégories d'origine au-dessus de lui. */
export function restoreTopic(id) {
  if (!BUILTIN.has(String(id)) || TOPICS.has(String(id))) throw new HttpError(404, 'Rien à rétablir.');
  change(() => {
    for (const n of branch(BUILTIN.get(String(id)))) q.run('DELETE FROM topic_edits WHERE id = ? AND hidden = 1', n.id);
    for (let n = BUILTIN.get(String(id)); n && !TOPICS.has(n.id); n = BUILTIN.get(n.parent)) q.run('DELETE FROM topic_edits WHERE id = ?', n.id);
  });
}
