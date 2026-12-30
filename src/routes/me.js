// Mon compte : identité, mot de passe, appareils, moteurs IA personnels, export et suppression.
import { Router } from 'express';
import { q } from '../db/index.js';
import { HttpError, cleanText, jsonParse } from '../lib/util.js';
import { verifyPassword, hashPassword } from '../lib/crypto.js';
import { checkNewPassword } from '../lib/password.js';
import { rateLimit, revokeOtherSessions, currentSessionHash, destroySession } from '../lib/auth.js';
import { PROVIDERS } from '../llm/index.js';
import { listEngines, publicEngine, addEngine, updateEngine, removeEngine, setDefault, testEngine, availableModels, canUseOwnKeys } from '../services/engines.js';
import { deleteUser } from '../services/circle.js';
import { adminExists, mePayload, CURRENCIES } from './auth.js';

export const router = Router();

function confirmPassword(req) {
  rateLimit(`confirm:${req.user.id}`, 10, 15 * 60_000, 'Trop de mots de passe incorrects. Réessaie dans quelques minutes.');
  if (!verifyPassword(String(req.body.password || ''), req.user.password_hash)) throw new HttpError(403, 'Mot de passe incorrect.');
}

router.patch('/', (req, res) => {
  if (req.body.name !== undefined) {
    const name = cleanText(req.body.name, 40);
    if (!name) throw new HttpError(400, 'Indique un prénom ou un surnom.');
    q.run('UPDATE users SET name = ? WHERE id = ?', name, req.user.id);
  }
  if (req.body.currency !== undefined) {
    if (!CURRENCIES.includes(req.body.currency)) throw new HttpError(400, 'Devise inconnue.');
    q.run('UPDATE users SET currency = ? WHERE id = ?', req.body.currency, req.user.id);
  }
  res.json(mePayload(req.user.id));
});

router.post('/password', (req, res) => {
  confirmPassword(req);
  const next = checkNewPassword(req.body.next, req.user);
  q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), req.user.id);
  revokeOtherSessions(req, req.user.id);
  // Un lien « mot de passe oublié » encore en circulation ne doit pas défaire ce changement.
  q.run('DELETE FROM reset_tokens WHERE user_id = ?', req.user.id);
  res.json({ ok: true });
});

router.get('/sessions', (req, res) => {
  const here = currentSessionHash(req);
  const rows = q.all('SELECT token_hash, device, last_used_at, created_at FROM sessions WHERE user_id = ? ORDER BY COALESCE(last_used_at, created_at) DESC', req.user.id);
  res.json({ sessions: rows.map((s) => ({ device: s.device || 'Navigateur', usedAt: s.last_used_at || s.created_at, here: s.token_hash === here })) });
});
router.delete('/sessions', (req, res) => res.json({ closed: revokeOtherSessions(req, req.user.id) }));

// ---------------------------------------------------------------- moteurs IA personnels

router.get('/providers', (_req, res) => res.json({ providers: PROVIDERS }));

router.use('/engines', (req, _res, next) => {
  if (!canUseOwnKeys(req.user)) throw new HttpError(403, "Cette instance ne permet pas d'ajouter sa propre clé.");
  next();
});
router.get('/engines', (req, res) => res.json({ engines: listEngines(req.user.id).map(publicEngine) }));
router.post('/engines', async (req, res) => res.status(201).json(await addEngine(req.user.id, req.body)));
router.patch('/engines/:id', async (req, res) => res.json(await updateEngine(req.user.id, req.params.id, req.body)));
router.post('/engines/models', async (req, res) => {
  rateLimit(`engine-models:${req.user.id}`, 60);
  res.json({ models: await availableModels(req.user.id, req.body) });
});
router.post('/engines/:id/default', (req, res) => {
  setDefault(req.user.id, req.params.id);
  res.json({ ok: true });
});
router.post('/engines/:id/test', async (req, res) => {
  rateLimit(`engine-test:${req.user.id}`, 30);
  res.json(await testEngine(req.user.id, req.params.id));
});
router.delete('/engines/:id', (req, res) => {
  removeEngine(req.user.id, req.params.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- mes données

/** Tout ce que la personne a écrit, sans ce que d'autres ont noté sur elle (ce serait vendre la mèche). */
router.get('/export', (req, res) => {
  const id = req.user.id;
  const mine = (sql) => q.all(sql, id);
  res.set('Content-Disposition', 'attachment; filename="giftfinder-mes-donnees.json"');
  res.json({
    compte: { nom: req.user.name, email: req.user.email, devise: req.user.currency, creeLe: req.user.created_at },
    profils: mine('SELECT p.uuid AS id, p.name AS nom, p.birthday AS anniversaire, m.relation FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ?'),
    gouts: mine('SELECT p.name AS personne, i.topic AS gout, c.label AS precision, i.level AS niveau, i.updated_at AS date FROM interests i JOIN people p ON p.id = i.person_id LEFT JOIN custom_topics c ON i.topic = \'c:\' || c.uuid WHERE i.author_id = ?'),
    cartes: mine('SELECT p.name AS personne, a.key AS carte, COALESCE(a.nuance, a.value) AS reponse FROM answers a JOIN people p ON p.id = a.person_id WHERE a.author_id = ?'),
    objets: mine('SELECT p.name AS personne, b.label AS objet, b.created_at AS date FROM belongings b JOIN people p ON p.id = b.person_id WHERE b.author_id = ?'),
    notes: mine('SELECT p.name AS personne, n.kind AS type, n.text AS texte, n.happened_on AS date FROM notes n JOIN people p ON p.id = n.person_id WHERE n.author_id = ?'),
    // Sans statut : il dirait si un proche s'en occupe.
    demandes: mine("SELECT i.title AS cadeau, CASE WHEN i.detail_by = 'self' THEN i.url END AS lien, CASE WHEN i.detail_by = 'self' THEN i.price_max END AS prix, CASE WHEN i.detail_by = 'self' THEN i.currency END AS devise, i.criteria_self AS criteres, i.created_at AS date FROM ideas i JOIN people p ON p.id = i.person_id WHERE p.self_user_id = ? AND i.wished = 'self' AND i.withdrawn = 0"),
    idees: mine('SELECT p.name AS personne, i.title AS idee, i.why AS raison, i.based_on AS gouts, i.status AS statut, i.url AS lien, i.criteria_others AS criteres, i.event AS fete, i.paid AS paye, i.feedback AS accueil, i.card AS mot, i.created_at AS date FROM ideas i JOIN people p ON p.id = i.person_id WHERE i.author_id = ? AND i.wished IS NOT \'self\'').map((i) => ({ ...i, gouts: jsonParse(i.gouts, []) })),
  });
});

router.delete('/', (req, res) => {
  confirmPassword(req);
  if (req.user.role === 'admin' && q.one('SELECT COUNT(*) AS n FROM users').n > 1) {
    const others = q.one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0 AND id <> ?", req.user.id).n;
    if (adminExists() && !others) throw new HttpError(400, "Nomme d'abord un autre administrateur.");
  }
  destroySession(req, res);
  deleteUser(req.user.id);
  res.json({ ok: true });
});
