// « Est-ce le même objet ? » : comparaison souple de deux intitulés, pour éviter les doublons.
import { norm } from '../lib/util.js';

const STOP = new Set('un une des de le la les l d du a au aux en et ou pour avec sans sur son sa ses mon ma mes ce cette dans par qui que tout nouveau nouvelle petit petite grand grande beau belle'.split(' '));
// Mots trop généraux pour suffire à reconnaître un objet (« livre », « coffret »).
const WEAK = new Set('livre jeu kit coffret carte set sac boite place cour atelier abonnement accessoire lot edition tome pack bon box journee soiree'.split(' '));

export const words = (s) => [
  ...new Set(
    norm(String(s).replace(/œ/gi, 'oe'))
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !STOP.has(w))
      .map((w) => (w.length > 3 ? w.replace(/[sx]$/, '') : w))
  ),
];

export function sameThing(a, b) {
  const [x, y] = [words(a), words(b)];
  if (!x.length || !y.length) return false;
  const [small, big] = x.length <= y.length ? [x, y] : [y, x];
  const common = small.filter((w) => big.includes(w));
  const strong = common.filter((w) => !WEAK.has(w) && w.length > 1);
  if (!strong.length) return small.length === big.length && common.length === small.length;
  return common.length / small.length >= 0.75;
}
