// Noter sans réseau : ce qui ne peut pas partir attend sur l'appareil, et s'envoie au retour de la connexion.
// Gardé ici : les notes en attente, et les prénoms des proches pour pouvoir choisir de qui on parle.
// Tout est effacé à la déconnexion.
import { api } from './api.js';
import { state } from './state.js';

const QUEUE = 'gf-en-attente';
const KNOWN = 'gf-proches';

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const all = () => read(QUEUE, []);
const save = (list) => localStorage.setItem(QUEUE, JSON.stringify(list));

/** Identifiant d'envoi : un même ajout parti deux fois n'est enregistré qu'une fois. */
export function newRef() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Ce qui attend, pour le compte connecté. */
export const pending = () => all().filter((x) => x.user === state.me?.user.id);
export const forget = (ref) => save(all().filter((x) => x.ref !== ref));

/** Envoie, ou met en attente si le serveur est injoignable (renvoie alors { queued: true }). label : phrase à montrer. */
export async function send(path, body, label) {
  const ref = newRef();
  try {
    return await api.post(path, { ...body, ref });
  } catch (err) {
    if (err.status !== 0) throw err;
    try {
      save([...all(), { ref, user: state.me.user.id, path, body, label }]);
    } catch {
      throw err; // stockage plein ou interdit : mieux vaut le dire que de perdre la note
    }
    return { queued: true };
  }
}

let running = null;
async function sendAll() {
  let sent = 0;
  for (const x of pending()) {
    if (x.error) continue;
    // Déjà envoyé depuis un autre onglet.
    if (!all().some((y) => y.ref === x.ref)) continue;
    try {
      await api.post(x.path, { ...x.body, ref: x.ref });
      forget(x.ref);
      sent++;
    } catch (err) {
      if (err.status === 409) forget(x.ref); // déjà enregistré
      else if (err.status >= 400 && err.status < 500 && ![401, 403, 429].includes(err.status)) save(all().map((y) => (y.ref === x.ref ? { ...y, error: err.message } : y)));
      else break;
    }
  }
  return sent;
}

/** Envoie ce qui attend. Renvoie le nombre d'ajouts partis. */
export function flush() {
  if (!pending().some((x) => !x.error)) return Promise.resolve(0);
  running ||= (navigator.locks ? navigator.locks.request('gf-envoi', sendAll) : sendAll()).finally(() => (running = null));
  return running;
}

/** Retient de quoi noter sans réseau à la prochaine ouverture. */
export function rememberPeople(people, self) {
  try {
    localStorage.setItem(KNOWN, JSON.stringify({ name: state.about.name, user: state.me.user, people: people.map(({ id, name }) => ({ id, name })), self: { id: self.id } }));
  } catch {
    // Sans stockage, l'application marche, mais seulement avec du réseau.
  }
}
export const knownPeople = () => read(KNOWN, null);
export function clearDevice() {
  localStorage.removeItem(KNOWN);
  localStorage.removeItem(QUEUE);
}
