// Fêtes personnalisées (Fête des Mères, mariage, départ en retraite...) et export calendrier (.ics).
import { q, uuid } from '../db/index.js';
import { HttpError, cleanText } from '../lib/util.js';
import { daysTo, daysUntil } from './people.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function nextDateOf(eventDate, recurring, today = new Date()) {
  if (recurring) {
    const mmdd = eventDate.slice(5);
    const left = daysUntil(mmdd, today);
    const d = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) + left * 86_400_000);
    return { on: d.toISOString().slice(0, 10), in: left };
  }
  return { on: eventDate, in: daysTo(eventDate, today) };
}

export function listCustomEvents(user) {
  const rows = q.all(
    `SELECT e.*, p.uuid AS person_uuid, p.name AS person_name
     FROM custom_events e
     LEFT JOIN people p ON p.id = e.person_id
     WHERE e.user_id = ?
     ORDER BY e.event_date, e.created_at`,
    user.id
  );
  return rows.map((r) => {
    const next = nextDateOf(r.event_date, !!r.recurring);
    return {
      id: r.uuid,
      key: `custom:${r.uuid}:${next.on}`,
      title: r.title,
      date: r.event_date,
      recurring: !!r.recurring,
      on: next.on,
      in: next.in,
      person: r.person_uuid ? { id: r.person_uuid, name: r.person_name } : null,
    };
  }).sort((a, b) => a.in - b.in);
}

function validDate(v) {
  const s = String(v || '').trim();
  if (!DATE_RE.test(s)) throw new HttpError(400, 'Indique une date valide.');
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new HttpError(400, 'Indique une date valide.');
  return s;
}

export function createCustomEvent(user, body) {
  const title = cleanText(body.title, 80);
  if (title.length < 2) throw new HttpError(400, 'Indique le nom de la fête.');
  const date = validDate(body.date);
  const recurring = body.recurring !== false;
  let personId = null;
  if (body.personId) {
    const p = q.one('SELECT p.id FROM people p JOIN members m ON m.person_id = p.id WHERE p.uuid = ? AND m.user_id = ?', String(body.personId), user.id);
    if (!p) throw new HttpError(404, 'Proche introuvable.');
    personId = p.id;
  }
  const id = uuid();
  q.run('INSERT INTO custom_events (uuid, user_id, person_id, title, event_date, recurring) VALUES (?, ?, ?, ?, ?, ?)', id, user.id, personId, title, date, recurring ? 1 : 0);
  return listCustomEvents(user).find((e) => e.id === id);
}

export function updateCustomEvent(user, id, body) {
  const row = q.one('SELECT * FROM custom_events WHERE uuid = ? AND user_id = ?', String(id), user.id);
  if (!row) throw new HttpError(404, 'Fête introuvable.');
  const title = body.title !== undefined ? cleanText(body.title, 80) : row.title;
  if (title.length < 2) throw new HttpError(400, 'Indique le nom de la fête.');
  const date = body.date !== undefined ? validDate(body.date) : row.event_date;
  const recurring = body.recurring !== undefined ? (body.recurring ? 1 : 0) : row.recurring;
  let personId = row.person_id;
  if (body.personId !== undefined) {
    if (!body.personId) personId = null;
    else {
      const p = q.one('SELECT p.id FROM people p JOIN members m ON m.person_id = p.id WHERE p.uuid = ? AND m.user_id = ?', String(body.personId), user.id);
      if (!p) throw new HttpError(404, 'Proche introuvable.');
      personId = p.id;
    }
  }
  q.run('UPDATE custom_events SET title = ?, event_date = ?, recurring = ?, person_id = ? WHERE uuid = ?', title, date, recurring, personId, row.uuid);
  return listCustomEvents(user).find((e) => e.id === row.uuid);
}

export function deleteCustomEvent(user, id) {
  const r = q.run('DELETE FROM custom_events WHERE uuid = ? AND user_id = ?', String(id), user.id);
  if (!r.changes) throw new HttpError(404, 'Fête introuvable.');
  const prefix = `custom:${String(id)}`;
  q.run('DELETE FROM event_budgets WHERE user_id = ? AND (event = ? OR event LIKE ?)', user.id, prefix, `${prefix}:%`);
}

// ---------------------------------------------------------------- export calendrier .ics

const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
const icsDate = (iso) => iso.replace(/-/g, '');
function nextDay(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return icsDate(d.toISOString().slice(0, 10));
}

const isLeapYear = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
function birthdayIso(mmdd, year) {
  if (mmdd === '02-29' && !isLeapYear(year)) return `${year}-03-01`;
  return `${year}-${mmdd}`;
}

function vevent({ uid, summary, date, recurring, rrule, description }) {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${uid}@giftfinder`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`,
    `DTSTART;VALUE=DATE:${icsDate(date)}`,
    `DTEND;VALUE=DATE:${nextDay(date)}`,
    ...(rrule ? [`RRULE:${rrule}`] : recurring ? ['RRULE:FREQ=YEARLY'] : []),
    `SUMMARY:${icsEsc(summary)}`,
    ...(description ? [`DESCRIPTION:${icsEsc(description)}`] : []),
    'BEGIN:VALARM',
    'TRIGGER:-P14D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEsc(`Dans 14 jours : ${summary}`)}`,
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-P3D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEsc(`Dans 3 jours : ${summary}`)}`,
    'END:VALARM',
    'END:VEVENT',
  ];
  return lines.join('\r\n');
}

export function buildIcs(user, today = new Date()) {
  const year = today.getFullYear();
  const events = [
    vevent({ uid: `noel-${user.uuid}`, summary: 'Noël (cadeaux)', date: `${year}-12-25`, recurring: true, description: 'Pense à vérifier tes cadeaux sur GiftFinder.' }),
  ];
  const people = q.all('SELECT p.uuid, p.name, p.birthday FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? AND p.birthday IS NOT NULL', user.id);
  for (const p of people) {
    const isFeb29 = p.birthday === '02-29';
    events.push(vevent({
      uid: `bday-${p.uuid}`,
      summary: `Anniversaire de ${p.name}`,
      date: birthdayIso(p.birthday, year),
      recurring: true,
      rrule: isFeb29 ? 'FREQ=YEARLY;BYYEARDAY=60' : undefined,
      description: `Prépare le cadeau de ${p.name} sur GiftFinder.`,
    }));
  }
  for (const e of listCustomEvents(user)) {
    const isFeb29 = e.recurring && e.date.slice(5) === '02-29';
    events.push(vevent({
      uid: `custom-${e.id}`,
      summary: e.person ? `${e.title} (${e.person.name})` : e.title,
      date: e.date,
      recurring: e.recurring,
      rrule: isFeb29 ? 'FREQ=YEARLY;BYYEARDAY=60' : undefined,
      description: 'Fête ajoutée dans GiftFinder.',
    }));
  }
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GiftFinder//Calendrier des fetes//FR',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:GiftFinder — Fêtes et anniversaires',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
