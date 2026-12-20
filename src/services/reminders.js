// Rappels des occasions à venir (anniversaires, Noël, fêtes personnalisées), envoyés par e-mail à qui les a demandés.
// Deux échéances par occasion : l'avance réglée dans l'administration (14 jours par défaut), puis 3 jours avant.
// Calculés en arrière-plan par le planificateur d'e-mails ; la clé de chaque message évite tout doublon.
import { q } from '../db/index.js';
import { getSetting } from './settings.js';
import { eventsOf } from './people.js';
import { listCustomEvents } from './events.js';
import { queueMail } from './mail-notify.js';

const when = (days) => (days <= 0 ? 'aujourd’hui' : days === 1 ? 'demain' : `dans ${days} jours`);

/** Plus petite échéance qui couvre le délai restant, ou null si l'occasion est trop loin (ou passée). */
export function reminderStep(daysLeft, lead) {
  if (daysLeft < 0 || daysLeft > lead) return null;
  return [...new Set([3, lead])].sort((a, b) => a - b).find((t) => daysLeft <= t) ?? null;
}

/** Met en file les rappels dus pour une personne. `today` ne sert qu'aux tests. */
export function refreshReminders(user, { today = new Date() } = {}) {
  const lead = Math.max(1, Number(getSetting('mail.leadDays')) || 14);
  // Les profils que la personne complète, sauf le sien : elle ne prépare pas son propre cadeau.
  const people = q.all(
    'SELECT p.* FROM people p JOIN members m ON m.person_id = p.id WHERE m.user_id = ? AND (p.self_user_id IS NULL OR p.self_user_id <> ?) ORDER BY p.name',
    user.id,
    user.id
  );
  for (const p of people) {
    for (const e of eventsOf(p, { today }).filter((x) => x.kind === 'anniversaire')) {
      const step = reminderStep(e.in, lead);
      if (step === null) continue;
      queueMail(user.id, {
        key: `occ:${p.uuid}:${e.event}:${step}`,
        title: `L’anniversaire de ${p.name} est ${when(e.in)}.`,
        body: 'Il est temps de lui trouver une idée de cadeau.',
        link: `#/p/${p.uuid}`,
      });
    }
  }
  // Noël ne dépend de personne : un seul rappel par échéance, quel que soit le nombre de proches.
  for (const e of eventsOf({ birthday: null }, { today }).filter((x) => x.kind === 'noel')) {
    const step = reminderStep(e.in, lead);
    if (step !== null) queueMail(user.id, { key: `noel:${e.event}:${step}`, title: `Noël est ${when(e.in)}.`, body: 'Pense à noter tes idées de cadeaux.', link: '#/' });
  }
  for (const e of listCustomEvents(user)) {
    const step = reminderStep(e.in, lead);
    if (step === null) continue;
    queueMail(user.id, { key: `custom:${e.key}:${e.on}:${step}`, title: `${e.title} est ${when(e.in)}.`, body: e.person ? `Pense à ${e.person.name}.` : '', link: e.person ? `#/p/${e.person.id}` : '#/' });
  }
}
