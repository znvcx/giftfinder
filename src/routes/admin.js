import { Router } from 'express';
import { q } from '../db/index.js';
import { HttpError, cleanText, clamp } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import {
  allSettings,
  updateSettings,
  adminConfigPayload,
  resetSection,
  resetAllSettings,
  clearSecret,
  exportConfig,
  validateImport,
  importConfig,
  listHistory,
  rollbackConfig,
} from '../services/settings.js';
import { listEngines, publicEngine, addEngine, updateEngine, removeEngine, setDefault, testEngine, availableModels } from '../services/engines.js';
import { deleteUser } from '../services/circle.js';
import { adminTree, addTopic, editTopic, removeTopic, restoreTopic, planTopic, addPlanned } from '../services/topics.js';
import { createResetToken } from './auth.js';
import { sendMail, mailSettings } from '../services/mail.js';
import { telemetryStatus, setTelemetry } from '../services/telemetry.js';

export const router = Router();

router.get('/', (_req, res) => {
  const month = q.one("SELECT COUNT(*) AS calls, COALESCE(SUM(cost), 0) AS cost FROM usage WHERE instance_ai = 1 AND created_at >= date('now', 'start of month')");
  res.json({
    settings: allSettings(),
    engines: listEngines(null).map(publicEngine),
    month,
    users: q.all("SELECT u.*, (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.instance_ai = 1 AND g.created_at >= date('now', 'start of month')) AS calls, EXISTS (SELECT 1 FROM ai_engines e WHERE e.user_id = u.id) AS own_key FROM users u ORDER BY u.created_at LIMIT 500").map((u) => ({
      id: u.uuid,
      name: u.name,
      email: u.email,
      role: u.role,
      disabled: !!u.disabled,
      lastSeenAt: u.last_seen_at,
      calls: u.calls,
      instanceKeys: !!u.instance_keys,
      ownKey: !!u.own_key,
      self: u.id === _req.user.id,
    })),
  });
});

router.patch('/settings', (req, res) => {
  const b = req.body;
  const patch = {};
  if (b.instanceName !== undefined) patch.instanceName = cleanText(b.instanceName, 30) || 'GiftFinder';
  if (b.allowRegistration !== undefined) patch.registrationMode = b.allowRegistration ? 'open' : 'closed';
  if (b.registrationMode !== undefined) patch.registrationMode = b.registrationMode;
  if (b.userKeys !== undefined) patch.userKeys = !!b.userKeys;
  if (b.dailyQuota !== undefined) patch.dailyQuota = clamp(Math.round(Number(b.dailyQuota) || 0), 0, 10_000);
  if (b.monthlyBudget !== undefined) patch.monthlyBudget = clamp(Number(b.monthlyBudget) || 0, 0, 100_000);
  const result = updateSettings(patch, req.user);
  res.json({ settings: result.settings });
});

// ---------------------------------------------------------------- participation aux statistiques communes

router.get('/telemetry', (_req, res) => res.json(telemetryStatus()));
router.post('/telemetry', (req, res) => {
  if (typeof req.body.enabled !== 'boolean') throw new HttpError(400, 'Réponds par oui ou par non.');
  res.json(setTelemetry(req.body.enabled));
});

// ---------------------------------------------------------------- panneau de configuration complet

router.get('/config', (_req, res) => res.json(adminConfigPayload()));

router.patch('/config', (req, res) => {
  const result = updateSettings(req.body.settings || req.body, req.user, { action: 'update' });
  res.json({ ...result, history: listHistory(30) });
});

router.post('/config/reset', (req, res) => {
  const section = req.body.section ? String(req.body.section) : null;
  const result = section ? resetSection(section, req.user) : resetAllSettings(req.user);
  res.json({ ...result, history: listHistory(30) });
});

router.delete('/config/secret/:key', (req, res) => {
  const result = clearSecret(String(req.params.key), req.user);
  res.json({ ...result, history: listHistory(30) });
});

router.get('/config/export', (_req, res) => {
  const payload = exportConfig();
  res.set('Content-Disposition', `attachment; filename="giftfinder-config-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(payload);
});

router.post('/config/import/validate', (req, res) => {
  res.json(validateImport(req.body));
});

router.post('/config/import', (req, res) => {
  const check = validateImport(req.body);
  if (!check.ok) {
    const err = new HttpError(400, check.errors[0]);
    err.errors = check.errors;
    throw err;
  }
  const result = importConfig(req.body, req.user);
  res.json({ ...result, warnings: check.warnings, history: listHistory(30) });
});

router.get('/config/history', (_req, res) => res.json({ history: listHistory(50) }));

router.post('/config/history/:id/rollback', (req, res) => {
  const result = rollbackConfig(req.params.id, req.user);
  res.json({ ...result, history: listHistory(30) });
});

// Message d'essai vers l'adresse du compte administrateur lui-même : jamais vers une adresse saisie, pour ne pas servir de relais.
router.post('/mail/test', async (req, res) => {
  rateLimit(`mail-test:${req.user.id}`, 6, 10 * 60_000);
  const s = mailSettings();
  await sendMail({
    to: req.user.email,
    force: true,
    subject: `Essai d'envoi depuis ${s.fromName || 'Finder'}`,
    text: `Bonjour,\n\nCe message confirme que l'envoi d'e-mails par Mailgun fonctionne sur cette instance.\n\nPense à activer « Envoyer des e-mails » dans la configuration si ce n'est pas déjà fait.`,
  });
  res.json({ ok: true, to: req.user.email, enabled: s.enabled, publicUrl: !!s.publicUrl });
});

router.post('/engines', async (req, res) => res.status(201).json(await addEngine(null, req.body)));
router.patch('/engines/:id', async (req, res) => res.json(await updateEngine(null, req.params.id, req.body)));
router.post('/engines/models', async (req, res) => {
  rateLimit(`engine-models:${req.user.id}`, 60);
  res.json({ models: await availableModels(null, req.body) });
});
router.post('/engines/:id/default', (req, res) => {
  setDefault(null, req.params.id);
  res.json({ ok: true });
});
router.post('/engines/:id/test', async (req, res) => {
  rateLimit(`engine-test:${req.user.id}`, 30);
  res.json(await testEngine(null, req.params.id));
});
router.delete('/engines/:id', (req, res) => {
  removeEngine(null, req.params.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- arbre des goûts

router.get('/topics', (_req, res) => res.json(adminTree()));
router.post('/topics', (req, res) => {
  const id = addTopic(req.body.label, req.body.parent);
  res.status(201).json({ ...adminTree(), id });
});
// L'IA choisit la catégorie (et la crée si aucune ne convient) ; sans IA, l'ajout reste manuel.
router.post('/topics/ai', async (req, res) => {
  rateLimit(`ai:${req.user.id}`, 60, 3600_000, 'Beaucoup de demandes à la fois : réessaie dans un moment.');
  let plan;
  try {
    plan = await planTopic(req.user, req.body.label);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error('[classement]', err.message);
    throw new HttpError(502, 'Le moteur IA n’a pas répondu. Tu peux ajouter le thème à la main.');
  }
  if (!plan) throw new HttpError(409, 'Aucun moteur IA disponible. Tu peux ajouter le thème à la main.');
  const placed = addPlanned(plan);
  res.status(201).json({ ...adminTree(), ...placed });
});
router.patch('/topics/:id', (req, res) => {
  editTopic(req.params.id, req.body.label, req.body.parent);
  res.json(adminTree());
});
router.delete('/topics/:id', (req, res) => {
  removeTopic(req.params.id);
  res.json(adminTree());
});
router.post('/topics/:id/restore', (req, res) => {
  restoreTopic(req.params.id);
  res.json(adminTree());
});

// ---------------------------------------------------------------- comptes

function target(req) {
  const u = q.one('SELECT * FROM users WHERE uuid = ?', String(req.params.id));
  if (!u) throw new HttpError(404, 'Compte introuvable.');
  if (u.id === req.user.id) throw new HttpError(400, 'Utilise ta page « Mon compte » pour ton propre compte.');
  return u;
}

router.patch('/users/:id', (req, res) => {
  const u = target(req);
  if (['user', 'admin'].includes(req.body.role)) q.run('UPDATE users SET role = ? WHERE id = ?', req.body.role, u.id);
  if (req.body.instanceKeys !== undefined) {
    if (typeof req.body.instanceKeys !== 'boolean') throw new HttpError(400, 'Valeur invalide.');
    q.run('UPDATE users SET instance_keys = ? WHERE id = ?', req.body.instanceKeys, u.id);
    console.log(`[admin] #${req.user.id} : compte #${u.id} ${req.body.instanceKeys ? 'a accès aux' : "n'a plus accès aux"} clés IA de l'instance.`);
  }
  if (req.body.disabled !== undefined) {
    q.run('UPDATE users SET disabled = ? WHERE id = ?', !!req.body.disabled, u.id);
    if (req.body.disabled) q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  }
  res.json({ ok: true });
});

// Mot de passe oublié : un lien à transmettre soi-même à la personne (l'application n'envoie pas d'e-mail).
router.post('/users/:id/reset-link', (req, res) => {
  const u = target(req);
  if (u.disabled) throw new HttpError(400, "Ce compte est suspendu : réactive-le d'abord.");
  res.json(createResetToken(u.id));
});

router.delete('/users/:id', (req, res) => {
  deleteUser(target(req).id);
  res.json({ ok: true });
});
