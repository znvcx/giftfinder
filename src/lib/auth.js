import { q, now } from '../db/index.js';
import { config } from '../config.js';
import { randomToken, sha256 } from './crypto.js';
import { HttpError } from './util.js';
import { getSetting } from '../services/settings.js';

const COOKIE = 'gf_sid';
const MAX_SESSIONS = 20;

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k !== name) continue;
    try {
      return decodeURIComponent(v.join('='));
    } catch {
      return null;
    }
  }
  return null;
}

// Secure si SECURE_COOKIES le dit, ou si la requête est arrivée en HTTPS à travers le proxy local.
const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'strict', secure: config.secureCookies || !!req?.secure, path: config.basePath });

/** Libellé lisible de l'appareil, d'après l'en-tête User-Agent (« Firefox, Windows »). */
export function deviceLabel(ua = '') {
  ua = String(ua);
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser}, ${os}` : browser;
}

export function createSession(res, userId) {
  const token = randomToken();
  const ttl = getSetting('sessionDays') * 24 * 3600 * 1000;
  q.run('INSERT INTO sessions (token_hash, user_id, expires_at, device, last_used_at) VALUES (?, ?, ?, ?, ?)', sha256(token), userId, now(ttl), deviceLabel(res.req?.headers['user-agent']), now());
  // Au-delà de 20 appareils, les plus anciennes sessions sont fermées.
  q.run(
    `DELETE FROM sessions WHERE user_id = ? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id = ? ORDER BY COALESCE(last_used_at, created_at) DESC LIMIT ${MAX_SESSIONS})`,
    userId,
    userId
  );
  res.cookie(COOKIE, token, { ...cookieOptions(res.req), maxAge: ttl });
}

export const currentSessionHash = (req) => {
  const token = readCookie(req, COOKIE);
  return token ? sha256(token) : '';
};

export function destroySession(req, res) {
  q.run('DELETE FROM sessions WHERE token_hash = ?', currentSessionHash(req));
  res.clearCookie(COOKIE, cookieOptions(req));
}

/** Ferme toutes les sessions de la personne sauf celle de la requête. */
export const revokeOtherSessions = (req, userId) => q.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', userId, currentSessionHash(req)).changes;

const stale = (t) => !t || Date.now() - Date.parse(t.replace(' ', 'T') + 'Z') > 300_000;

/** Attache req.user si une session valide existe (compte non suspendu). */
export function loadUser(req, _res, next) {
  const hash = currentSessionHash(req);
  if (hash) {
    req.user = q.one('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0', hash, now());
    if (req.user && stale(req.user.last_seen_at)) {
      q.run('UPDATE users SET last_seen_at = ? WHERE id = ?', now(), req.user.id);
      q.run('UPDATE sessions SET last_used_at = ? WHERE token_hash = ?', now(), hash);
    }
  }
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) throw new HttpError(401, 'Connecte-toi pour continuer.');
  next();
}

export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') throw new HttpError(403, 'Réservé aux administrateurs.');
  next();
}

/** Protection CSRF : toute requête qui modifie porte un en-tête qu'un autre site ne peut pas ajouter sans CORS. */
export function requireHeader(req, _res, next) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-giftfinder'] !== '1') throw new HttpError(403, 'Requête refusée.');
  next();
}

// Limiteur en mémoire (connexion, inscription, appels à l'IA), purgé régulièrement.
const attempts = new Map();
export function rateLimit(key, max = 10, windowMs = 15 * 60_000, message = 'Trop de tentatives. Réessaie dans quelques minutes.') {
  const t = Date.now();
  const entry = attempts.get(key);
  if (!entry || t > entry.until) {
    attempts.set(key, { until: t + windowMs, count: 1 });
    return;
  }
  entry.count += 1;
  if (entry.count > max) throw new HttpError(429, message);
}
let cleanupTimer = null;

/** Démarre la purge périodique des compteurs en mémoire et des jetons expirés en base. */
export function startCleanupTimer() {
  if (cleanupTimer) return cleanupTimer;
  cleanupTimer = setInterval(() => {
    const t = Date.now();
    for (const [k, e] of attempts) if (t > e.until) attempts.delete(k);
    for (const table of ['sessions', 'reset_tokens', 'invites', 'guest_links', 'public_wish_links']) q.run(`DELETE FROM ${table} WHERE expires_at <= ?`, now());
  }, 10 * 60_000);
  cleanupTimer.unref();
  return cleanupTimer;
}
