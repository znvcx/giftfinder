// Routes du carnet de notes et des photos jointes.
import { Router } from 'express';
import { q, tx, uuid } from '../db/index.js';
import { HttpError, cleanText, jsonParse } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { publicPerson } from '../services/people.js';
import { addPhoto, photosByOwner, getPhoto, deletePhoto, deletePhotosFor } from '../services/photos.js';
import { NOTE_KINDS, learnLocally, learnWithAI } from '../services/learn.js';
import { withPerson, refOf, validIsoDate, aiLimit } from './people-helpers.js';

export const router = Router();
withPerson(router);

const noteRow = (n, userId, photosMap = null) => ({ id: n.uuid, kind: n.kind, text: n.text, on: n.happened_on, pinned: !!n.pinned, learned: jsonParse(n.learned, []), author: n.author, mine: n.author_id === userId, bySelf: n.source === 'self', photos: photosMap ? (photosMap.get(n.uuid) || []) : [] });
const noteSql = 'SELECT n.*, u.name AS author FROM notes n JOIN users u ON u.id = n.author_id WHERE n.person_id = ?';

function ownNote(req) {
  const n = q.one(`${noteSql} AND n.uuid = ? AND n.author_id = ?`, req.person.id, req.params.note, req.user.id);
  if (!n) throw new HttpError(404, 'Note introuvable.');
  return n;
}

router.get('/people/:id/notes', (req, res) => {
  const p = req.person;
  const photos = photosByOwner(p, 'note');
  const rows = q.all(`${noteSql}${p.as === 'self' ? " AND n.source = 'self'" : ''} ORDER BY n.pinned DESC, n.happened_on DESC, n.created_at DESC, n.rowid DESC LIMIT 300`, p.id);
  res.json({ notes: rows.map((n) => noteRow(n, req.user.id, photos)) });
});

router.post('/people/:id/notes', (req, res) => {
  const p = req.person;
  rateLimit(`notes:${req.user.id}`, 120, 3600_000, 'Beaucoup de notes à la fois : réessaie dans un moment.');
  const kind = Object.hasOwn(NOTE_KINDS, req.body.kind) ? req.body.kind : 'other';
  const text = cleanText(req.body.text, 600);
  if (text.length < 2) throw new HttpError(400, 'Écris quelques mots.');
  const today = new Date().toISOString().slice(0, 10);
  const on = validIsoDate(req.body.on) || today;
  // Une note écrite sans réseau peut partir deux fois : on ne la garde qu'une.
  const ref = refOf(req.body.ref);
  const twin = ref && q.one(`${noteSql} AND n.uuid = ? AND n.author_id = ?`, p.id, ref, req.user.id);
  if (twin) return res.json({ note: noteRow(twin, req.user.id, photosByOwner(p, 'note')), person: publicPerson(p) });
  const note = { uuid: ref && !q.one('SELECT 1 FROM notes WHERE uuid = ?', ref) ? ref : uuid(), kind, text };
  tx(() => {
    q.run('INSERT INTO notes (uuid, person_id, kind, text, happened_on, source, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)', note.uuid, p.id, kind, text, on, p.source, req.user.id);
    learnLocally(p, req.user.id, note);
  });
  return res.status(201).json({ note: noteRow(q.one(`${noteSql} AND n.uuid = ?`, p.id, note.uuid), req.user.id), person: publicPerson(p) });
});

/** Modifie une note (texte, genre, date) ou l'épingle. */
router.patch('/people/:id/notes/:note', (req, res) => {
  const p = req.person;
  const note = q.one(`${noteSql} AND n.uuid = ?${p.as === 'self' ? " AND n.source = 'self'" : ''}`, p.id, req.params.note);
  if (!note) throw new HttpError(404, 'Note introuvable.');
  const b = req.body;
  if (b.pinned !== undefined && (b.text === undefined && b.kind === undefined && b.on === undefined)) {
    q.run('UPDATE notes SET pinned = ? WHERE uuid = ?', b.pinned ? 1 : 0, note.uuid);
  } else {
    if (note.author_id !== req.user.id) throw new HttpError(403, 'Seule la personne qui a écrit cette note peut la modifier.');
    const kind = b.kind !== undefined && Object.hasOwn(NOTE_KINDS, b.kind) ? b.kind : note.kind;
    const text = b.text !== undefined ? cleanText(b.text, 600) : note.text;
    if (text.length < 2) throw new HttpError(400, 'Écris quelques mots.');
    const on = b.on !== undefined ? (validIsoDate(b.on) || note.happened_on) : note.happened_on;
    const pinned = b.pinned !== undefined ? (b.pinned ? 1 : 0) : note.pinned;
    q.run('UPDATE notes SET kind = ?, text = ?, happened_on = ?, pinned = ? WHERE uuid = ?', kind, text, on, pinned, note.uuid);
  }
  res.json({ note: noteRow(q.one(`${noteSql} AND n.uuid = ?`, p.id, note.uuid), req.user.id, photosByOwner(p, 'note')), person: publicPerson(p) });
});

// ---------------------------------------------------------------- photos jointes

router.post('/people/:id/photos', (req, res) => {
  rateLimit(`photo:${req.user.id}`, 60, 3600_000, 'Beaucoup de photos envoyées à la fois.');
  const photo = addPhoto(req.person, req.user.id, req.body);
  res.status(201).json({ photo });
});
router.get('/people/:id/photos/:photo', (req, res) => {
  const row = getPhoto(req.person, req.params.photo);
  res
    .set({
      'Content-Type': row.type,
      'Content-Disposition': `inline; filename="${row.filename}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox",
      'Cache-Control': 'private, max-age=604800',
    })
    .end(Buffer.from(row.data));
});
router.delete('/people/:id/photos/:photo', (req, res) => {
  deletePhoto(req.person, req.user.id, req.params.photo);
  res.json({ ok: true });
});

/** Relecture de la note par l'IA, demandée juste après l'ajout (sans faire attendre l'enregistrement). */
router.post('/people/:id/notes/:note/learn', async (req, res) => {
  const note = ownNote(req);
  rateLimit(`learn:${note.uuid}`, 3);
  aiLimit(req);
  try {
    await learnWithAI(req.person, req.user, note);
  } catch (err) {
    console.error('[carnet]', err.message);
    throw new HttpError(502, 'La note est enregistrée, mais le moteur IA n’a pas pu la relire.');
  }
  res.json({ note: noteRow(ownNote(req), req.user.id, photosByOwner(req.person, 'note')), person: publicPerson(req.person) });
});

/** Retire une chose mal comprise. */
router.delete('/people/:id/notes/:note/learned/:what', (req, res) => {
  const note = ownNote(req);
  const p = req.person;
  const learned = jsonParse(note.learned, []);
  const x = learned.find((l) => l.id === req.params.what);
  if (x) {
    tx(() => {
      if (x.type === 'own') {
        q.run('DELETE FROM belongings WHERE uuid = ? AND person_id = ?', x.id, p.id);
        deletePhotosFor(p.id, 'belonging', x.id);
      } else q.run('DELETE FROM interests WHERE person_id = ? AND topic = ? AND source = ?', p.id, x.id, p.source);
      if (x.id.startsWith('c:')) q.run('DELETE FROM custom_topics WHERE uuid = ? AND person_id = ? AND source = ?', x.id.slice(2), p.id, p.source);
      q.run('UPDATE notes SET learned = ? WHERE uuid = ?', JSON.stringify(learned.filter((l) => l !== x)), note.uuid);
    });
  }
  res.json({ note: noteRow(ownNote(req), req.user.id, photosByOwner(p, 'note')), person: publicPerson(p) });
});

router.delete('/people/:id/notes/:note', (req, res) => {
  const note = ownNote(req);
  tx(() => {
    q.run('DELETE FROM notes WHERE uuid = ?', note.uuid);
    deletePhotosFor(req.person.id, 'note', note.uuid);
  });
  res.json({ ok: true });
});
