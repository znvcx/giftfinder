import { Router } from 'express';
import crypto from 'node:crypto';
import { q, uuid, now } from '../db/index.js';
import { config } from '../config.js';
import { hashPassword, verifyPassword, needsRehash, safeEqual, sha256, randomToken } from '../lib/crypto.js';
import { createSession, destroySession, rateLimit, requireAuth } from '../lib/auth.js';
import { HttpError, cleanText } from '../lib/util.js';
import { checkNewPassword, EMAIL_RE } from '../lib/password.js';
import { getSetting, instanceKeysForNewAccount } from '../services/settings.js';
import { enginesFor, usedToday, listEngines, hasInstanceAccess, canUseOwnKeys } from '../services/engines.js';
import { askTelemetry } from '../services/telemetry.js';
import { findInvite } from '../services/circle.js';

export const router = Router();

export const CURRENCIES = ['EUR', 'CHF', 'CAD', 'USD', 'GBP'];

// Haché factice : une adresse inconnue coûte le même calcul qu'un vrai compte (pas d'énumération par le temps de réponse).
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

export const adminExists = () => !!q.one("SELECT 1 FROM users WHERE role = 'admin' AND disabled = 0");

export function mePayload(userId) {
  const u = q.one('SELECT * FROM users WHERE id = ?', userId);
  const engines = enginesFor(u);
  const own = canUseOwnKeys(u) && listEngines(u.id).length > 0;
  const quota = getSetting('dailyQuota');
  return {
    telemetryAsk: askTelemetry(u.role === 'admin'),
    user: { id: u.uuid, email: u.email, name: u.name, role: u.role, currency: u.currency, createdAt: u.created_at },
    ai: {
      available: engines.chain.length > 0,
      own,
      reason: engines.reason,
      // Faux : ce compte ne peut utiliser que sa propre clé.
      instanceKeys: hasInstanceAccess(u),
      quota: !own && hasInstanceAccess(u) && u.role !== 'admin' && quota > 0 ? { limit: quota, used: usedToday(u.id) } : null,
    },
    instance: { name: getSetting('instanceName'), userKeys: canUseOwnKeys(u) },
  };
}

const invited = (token) => {
  try {
    return !!token && !!findInvite(token);
  } catch {
    return false;
  }
};

router.post('/register', (req, res) => {
  const code = cleanText(req.body.setupCode, 200);
  if (code) rateLimit(`setup:${req.ip}`, 8, 3600_000);
  const codeOk = !!config.setupCode && !!code && safeEqual(code, config.setupCode);
  if (code && config.setupCode && !codeOk) throw new HttpError(403, "Ce code d'installation n'est pas le bon.");
  // Sans code configuré (installation locale), le tout premier compte devient administrateur.
  const firstUser = !q.one('SELECT 1 FROM users LIMIT 1');
  const admin = !adminExists() && (codeOk || (!config.setupCode && firstUser));
  // Une invitation valable ouvre la porte même quand les inscriptions publiques sont fermées.
  if (getSetting('registrationMode') === 'closed' && !admin && !invited(req.body.invite)) throw new HttpError(403, 'Les inscriptions sont fermées ici. Demande une invitation à un proche.');

  const email = cleanText(req.body.email, 254).toLowerCase();
  const name = cleanText(req.body.name, 40);
  const password = String(req.body.password || '');
  if (!name) throw new HttpError(400, 'Indique un prénom ou un surnom.');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, "L'adresse e-mail n'est pas valide.");
  checkNewPassword(password, { email, name });
  rateLimit(`register:${req.ip}`, 8, 3600_000);
  if (q.one('SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'Un compte existe déjà avec cette adresse.');
  const currency = CURRENCIES.includes(req.body.currency) ? req.body.currency : 'EUR';
  const r = q.run('INSERT INTO users (uuid, email, name, password_hash, role, currency, instance_keys, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', uuid(), email, name, hashPassword(password), admin ? 'admin' : 'user', currency, instanceKeysForNewAccount(), now());
  createSession(res, r.lastInsertRowid);
  res.status(201).json(mePayload(r.lastInsertRowid));
});

router.post('/login', (req, res) => {
  const email = cleanText(req.body.email, 254).toLowerCase();
  const password = String(req.body.password || '');
  rateLimit(`login:${req.ip}`);
  rateLimit(`login-id:${email}`, 20);
  const user = q.one('SELECT * FROM users WHERE email = ?', email);
  const valid = verifyPassword(password, user?.password_hash || DUMMY_HASH);
  if (!user || !valid) throw new HttpError(401, 'Adresse e-mail ou mot de passe incorrect.');
  if (user.disabled) throw new HttpError(403, 'Ce compte a été suspendu par un administrateur.');
  if (needsRehash(user.password_hash)) q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), user.id);
  createSession(res, user.id);
  res.json(mePayload(user.id));
});

router.post('/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => res.json(mePayload(req.user.id)));

// ---------------------------------------------------------------- mot de passe oublié (lien créé par un administrateur)

export function createResetToken(userId) {
  const token = randomToken(24);
  const expiresAt = now(48 * 3600_000);
  q.run('DELETE FROM reset_tokens WHERE user_id = ?', userId);
  q.run('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), userId, expiresAt);
  return { token, path: `#/reset-password/${token}`, expiresAt };
}

function resetRow(req, token) {
  rateLimit(`reset:${req.ip}`, 30);
  const r = q.one('SELECT r.user_id, u.name, u.email FROM reset_tokens r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.expires_at > ? AND u.disabled = 0', sha256(cleanText(token, 100)), now());
  if (!r) throw new HttpError(404, "Ce lien n'est plus valable. Demande-en un nouveau à un administrateur.");
  return r;
}

router.get('/reset/:token', (req, res) => {
  const { name, email } = resetRow(req, req.params.token);
  res.json({ name, email });
});

router.post('/reset', (req, res) => {
  const r = resetRow(req, req.body.token);
  const password = checkNewPassword(req.body.password, r);
  q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), r.user_id);
  // Lien à usage unique ; les sessions ouvertes avant (peut-être par quelqu'un d'autre) sont fermées.
  q.run('DELETE FROM reset_tokens WHERE user_id = ?', r.user_id);
  q.run('DELETE FROM sessions WHERE user_id = ?', r.user_id);
  createSession(res, r.user_id);
  res.json(mePayload(r.user_id));
});
