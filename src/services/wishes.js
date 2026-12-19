// Cadeaux précisément demandés. Ils vivent parmi les idées (on les réserve, on les offre de la même façon),
// avec wished = qui l'a dit : 'self' la personne elle-même, 'others' un proche qui l'a entendu.
//
// La personne relit ses propres demandes, et rien d'autre : ni si quelqu'un s'en occupe, ni si c'est déjà acheté.
import { q, tx, uuid } from '../db/index.js';
import { HttpError, cleanText, norm } from '../lib/util.js';
import { addBelonging } from './learn.js';
import { inferLocally } from './clues.js';

/** Ses propres demandes, telles qu'elle les a écrites. */
export const ownWishes = (p) =>
  q.all("SELECT uuid, title FROM ideas WHERE person_id = ? AND wished = 'self' AND withdrawn = 0 ORDER BY created_at DESC, rowid DESC", p.id).map((w) => ({ id: w.uuid, title: w.title }));

/** Enregistre une demande. Renvoie les goûts qu'elle révèle à première lecture ; l'IA complète ensuite. */
export function addWish(p, user, text) {
  const title = cleanText(text, 140).replace(/\s+/g, ' ');
  if (title.length < 2) throw new HttpError(400, 'Écris le cadeau souhaité.');
  const same = q.all("SELECT * FROM ideas WHERE person_id = ? AND wished IS NOT NULL AND status IN ('kept', 'reserved') ORDER BY wished = 'others'", p.id).filter((w) => norm(w.title) === norm(title));
  const said = same.find((w) => w.wished === 'self');
  if (p.as === 'giver' && same.some((w) => !w.withdrawn)) throw new HttpError(409, 'Ce cadeau est déjà dans les demandes.');
  if (p.as === 'self') {
    if (said && !said.withdrawn) throw new HttpError(409, 'Ce cadeau est déjà dans tes demandes.');
    // Un proche l'avait déjà noté, ou la demande revient : même ligne, sans rien dire de ce qui se prépare.
    if (same[0]) {
      q.run("UPDATE ideas SET wished = 'self', withdrawn = 0, read = 0, author_id = ? WHERE uuid = ?", user.id, same[0].uuid);
      return inferLocally(p, user.id, title);
    }
  }
  const mine = q.one('SELECT COUNT(*) AS n FROM ideas WHERE person_id = ? AND wished = ? AND withdrawn = 0', p.id, p.source).n;
  if (mine >= 200) throw new HttpError(400, 'Deux cents demandes au maximum.');
  q.run(
    "INSERT INTO ideas (uuid, person_id, title, search, currency, engine, status, author_id, wished) VALUES (?, ?, ?, ?, ?, 'own', 'kept', ?, ?)",
    uuid(), p.id, title, title, user.currency, user.id, p.source
  );
  return inferLocally(p, user.id, title);
}

/** Retire une de ses demandes. Un proche qui s'en occupe la garde sous les yeux, signalée comme retirée. */
export function dropWish(p, user, id, have) {
  const w = p.as === 'self' && q.one("SELECT * FROM ideas WHERE uuid = ? AND person_id = ? AND wished = 'self' AND withdrawn = 0", String(id), p.id);
  if (!w) throw new HttpError(404, 'Demande introuvable.');
  tx(() => {
    if (w.status === 'reserved' || w.status === 'given') q.run('UPDATE ideas SET withdrawn = 1 WHERE uuid = ?', w.uuid);
    else q.run('DELETE FROM ideas WHERE uuid = ?', w.uuid);
    if (have) addBelonging(p, user.id, w.title, null, { read: !!w.read });
  });
}
