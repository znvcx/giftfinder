// Le carnet : vocabulaire des notes et ce qu'elles ont appris, partagés entre l'accueil et la fiche.
import { api } from './api.js';
import { state } from './state.js';
import { esc, listWords, toastError } from './ui.js';

export const NOTE_LABELS = {
  bought: { verb: 'a acheté ou reçu', hint: 'une guitare électrique d’occasion' },
  talked: { verb: 'a parlé de', hint: 'partir bivouaquer cet été' },
  likes: { verb: 's’intéresse à', hint: 'la poterie japonaise' },
  dislikes: { verb: 'n’aime pas, ou plus,', hint: 'les bougies parfumées' },
  other: { verb: 'à savoir :', hint: 'chausse du 39, préfère le bleu' },
};

/** Phrase qui dit ce que la note a changé dans le profil (HTML). */
export function learnedLine(note) {
  if (!note.learned.length) return 'Rien à ajouter au profil.';
  const own = note.learned.filter((l) => l.type === 'own').map((l) => `<b>${esc(l.label)}</b>`);
  const yes = note.learned.filter((l) => l.type === 'topic' && l.level > 0).map((l) => `<b>${esc(l.label)}</b>`);
  const no = note.learned.filter((l) => l.type === 'topic' && l.level < 0).map((l) => `<b>${esc(l.label)}</b>`);
  const out = [];
  if (own.length) out.push(`Ne sera plus proposé : ${listWords(own)}.`);
  if (yes.length) out.push(`Goût ajouté : ${listWords(yes)}.`);
  if (no.length) out.push(`Écarté : ${listWords(no)}.`);
  return out.join(' ');
}

/** Fait lire par l'IA les demandes, objets et intérêts récents. Sans réponse, ils seront lus la prochaine fois. */
export const enrich = (personId) => (state.me.ai.available ? api.post(`/people/${personId}/learn`).catch(() => null) : Promise.resolve(null));

/** Affiche un ajout et les goûts qu'il révèle. L'IA complète ensuite, sans bloquer la saisie. */
export function tellLearned(out, personId, base, { learned = [] }, onPerson = () => {}) {
  const turn = String(Number(out.dataset.turn || 0) + 1);
  out.dataset.turn = turn;
  const say = (l, end = '') => (out.innerHTML = [base, l.length ? learnedLine({ learned: l }) : '', end].filter(Boolean).join(' '));
  say(learned, state.me.ai.available ? 'L’IA regarde ce que cela dit des goûts…' : '');
  return enrich(personId).then((r) => {
    if (!out.isConnected) return;
    if (r) onPerson(r.person);
    if (out.dataset.turn === turn) say([...learned, ...(r?.learned || [])]);
  });
}

/** Fait relire la note par l'IA. En cas de panne, garde ce qui a déjà été compris. */
export async function readAgain(personId, note) {
  if (!state.me.ai.available) return { note };
  try {
    return await api.post(`/people/${personId}/notes/${note.id}/learn`);
  } catch (err) {
    toastError(err);
    return { note };
  }
}
