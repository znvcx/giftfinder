// Réglages de l'instance : schéma typé, cache mémoire avec invalidation à chaud,
// chiffrement des secrets, valeurs par défaut de secours et journal d'audit.
import { q, tx, uuid } from '../db/index.js';
import { config } from '../config.js';
import {
  CONFIG_SCHEMA_VERSION,
  CONFIG_DOMAINS,
  CONFIG_FIELDS,
  FIELD_MAP,
  DEFAULT_VALUES,
  REDACTED_MARKER,
  validateField,
  validatePatch,
  publicSchema,
} from '../config/schema.js';
import { jsonParse, HttpError } from '../lib/util.js';
import { encrypt, tryDecrypt, settingContext, keyHint } from '../lib/crypto.js';

let cache = null;
let cacheExpiresAt = 0;
let configVersion = 1;

export function invalidateSettingsCache() {
  cache = null;
  cacheExpiresAt = 0;
  configVersion++;
}

export function getConfigVersion() {
  return configVersion;
}

function loadRawMap() {
  const nowMs = Date.now();
  if (cache && nowMs < cacheExpiresAt) return cache;
  const rows = q.all('SELECT key, value FROM settings');
  const map = new Map();
  for (const row of rows) map.set(row.key, row.value);
  cache = map;
  // Relecture de la TTL depuis la map elle-même (avec fallback défaut).
  const ttlRaw = map.get('settingsCacheTtlSec');
  const ttlVal = ttlRaw !== undefined ? jsonParse(ttlRaw, DEFAULT_VALUES.settingsCacheTtlSec) : DEFAULT_VALUES.settingsCacheTtlSec;
  const ttlCheck = validateField(FIELD_MAP.get('settingsCacheTtlSec'), ttlVal);
  const ttlSec = ttlCheck.ok ? ttlCheck.value : DEFAULT_VALUES.settingsCacheTtlSec;
  cacheExpiresAt = nowMs + ttlSec * 1000;
  return map;
}

/**
 * Lit un paramètre avec validation et repli automatique sur sa valeur par défaut.
 * Pour un champ secret, renvoie la valeur déchiffrée (usage serveur uniquement).
 */
export function getSetting(name) {
  const field = FIELD_MAP.get(name);
  const map = loadRawMap();
  const raw = map.get(name);
  if (!field) return raw !== undefined ? jsonParse(raw, null) : undefined;
  const fallback = Array.isArray(field.default) ? [...field.default] : field.default;
  if (raw === undefined) return fallback;

  if (field.secret) {
    const stored = jsonParse(raw, '');
    if (!stored) return '';
    return tryDecrypt(stored, settingContext(name)) || '';
  }

  const parsed = jsonParse(raw, fallback);
  const check = validateField(field, parsed);
  return check.ok ? check.value : fallback;
}

/** Droit d'un nouveau compte aux moteurs IA de l'instance, selon le mode d'inscription (1 ou 0). */
export const instanceKeysForNewAccount = () => (getSetting('registrationMode') === 'own_keys' ? 0 : 1);

/** Indice sécurisé d'un secret (jamais la valeur en clair). */
function secretMeta(name) {
  const val = getSetting(name);
  return val ? { isSet: true, hint: keyHint(val) } : { isSet: false, hint: '' };
}

/** Écrit un paramètre en base (chiffré si secret) et invalide le cache immédiatement. */
export function setSetting(name, value) {
  const field = FIELD_MAP.get(name);
  let toStore = value;
  if (field) {
    const check = validateField(field, value);
    if (!check.ok) throw new HttpError(400, check.error);
    toStore = field.secret ? (check.value ? encrypt(check.value, settingContext(name)) : '') : check.value;
  }
  q.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    name,
    JSON.stringify(toStore)
  );
  invalidateSettingsCache();
}

/** Valeurs de tous les paramètres (secrets masqués par défaut pour ne jamais les exposer). */
export function allSettings({ includeSecrets = false } = {}) {
  const out = {};
  for (const field of CONFIG_FIELDS) {
    if (field.secret && !includeSecrets) {
      out[field.key] = '';
    } else {
      out[field.key] = getSetting(field.key);
    }
  }
  return out;
}

/** Métadonnées des secrets (sans valeur en clair) pour l'interface admin. */
export function secretsStatus() {
  const secrets = {};
  for (const field of CONFIG_FIELDS) {
    if (field.secret) secrets[field.key] = secretMeta(field.key);
  }
  return {
    fields: secrets,
    env: {
      appSecretConfigured: !!config.secret,
      setupCodeConfigured: !!config.setupCode,
      secureCookies: !!config.secureCookies,
    },
  };
}

/** Sous-ensemble public envoyé au navigateur dans /api/about (aucun secret, aucune donnée interne). */
export function publicConfig() {
  const out = {};
  for (const field of CONFIG_FIELDS) {
    if (field.public && !field.secret) out[field.key] = getSetting(field.key);
  }
  return out;
}

/** Instantané non-sensible (pour audit & rollback). */
function nonSecretSnapshot() {
  const snap = {};
  for (const field of CONFIG_FIELDS) {
    if (!field.secret) snap[field.key] = getSetting(field.key);
  }
  return snap;
}

function valuesEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function recordHistory({ action, actor, changes, snapshot }) {
  if (!Object.keys(changes).length) return null;
  const id = uuid();
  q.run(
    'INSERT INTO config_history (uuid, action, actor_id, actor_name, changes, snapshot) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    action,
    actor?.id ?? null,
    actor?.name || 'Système',
    JSON.stringify(changes),
    JSON.stringify(snapshot)
  );
  // Conserve au maximum les 100 dernières entrées d'audit.
  q.run(
    'DELETE FROM config_history WHERE id NOT IN (SELECT id FROM config_history ORDER BY id DESC LIMIT 100)'
  );
  return id;
}

/**
 * Applique un lot de modifications validées dans une transaction atomique
 * et journalise le diff (avant / après) avec masquage automatique des secrets.
 */
export function updateSettings(patch, actor, { action = 'update', allowUnknown = false } = {}) {
  const validation = validatePatch(patch, { allowUnknown, skipRedactedSecrets: true });
  if (!validation.ok) {
    const err = new HttpError(400, validation.errors[0]);
    err.errors = validation.errors;
    throw err;
  }
  const changes = {};
  tx(() => {
    for (const [key, nextVal] of Object.entries(validation.values)) {
      const field = FIELD_MAP.get(key);
      if (field.secret) {
        // Champ vide envoyé sans intention de supprimer = ignorer ; pour effacer, utiliser clearSecrets.
        const prev = getSetting(key);
        if (nextVal === prev) continue;
        changes[key] = {
          before: prev ? REDACTED_MARKER : '',
          after: nextVal ? REDACTED_MARKER : '',
          secret: true,
        };
        setSetting(key, nextVal);
      } else {
        const prev = getSetting(key);
        if (valuesEqual(prev, nextVal)) continue;
        changes[key] = { before: prev, after: nextVal };
        setSetting(key, nextVal);
      }
    }
    if (Object.keys(changes).length) {
      recordHistory({ action, actor, changes, snapshot: nonSecretSnapshot() });
    }
  });
  return {
    changed: Object.keys(changes),
    settings: allSettings(),
    secrets: secretsStatus(),
    version: getConfigVersion(),
  };
}

/** Restaure les valeurs par défaut d'un domaine (sans effacer les secrets sauf demande). */
export function resetSection(domainId, actor) {
  if (!CONFIG_DOMAINS.some((d) => d.id === domainId)) {
    throw new HttpError(404, 'Section de configuration introuvable.');
  }
  const patch = {};
  for (const field of CONFIG_FIELDS) {
    if (field.domain === domainId && !field.secret) {
      patch[field.key] = Array.isArray(field.default) ? [...field.default] : field.default;
    }
  }
  return updateSettings(patch, actor, { action: 'reset_section' });
}

/** Restaure les valeurs par défaut de tous les paramètres non secrets. */
export function resetAllSettings(actor) {
  const patch = {};
  for (const field of CONFIG_FIELDS) {
    if (!field.secret) {
      patch[field.key] = Array.isArray(field.default) ? [...field.default] : field.default;
    }
  }
  return updateSettings(patch, actor, { action: 'reset_all' });
}

/** Efface un champ secret explicitement. */
export function clearSecret(key, actor) {
  const field = FIELD_MAP.get(key);
  if (!field || !field.secret) throw new HttpError(400, 'Paramètre secret invalide.');
  return updateSettings({ [key]: '' }, actor, { action: 'update' });
}

/** Export JSON complet avec masquage automatique des secrets. */
export function exportConfig() {
  const values = {};
  for (const field of CONFIG_FIELDS) {
    if (field.secret) {
      const isSet = !!getSetting(field.key);
      values[field.key] = isSet ? REDACTED_MARKER : '';
    } else {
      values[field.key] = getSetting(field.key);
    }
  }
  return {
    app: 'GiftFinder',
    schemaVersion: CONFIG_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    settings: values,
  };
}

/** Valide un fichier JSON d'import sans rien modifier. */
export function validateImport(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errors: ['Le fichier importé doit être un objet JSON.'], warnings: [], changes: [], unknown: [] };
  }
  const rawSettings = payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
    ? payload.settings
    : payload;
  const check = validatePatch(rawSettings, { allowUnknown: true, skipRedactedSecrets: true });
  const warnings = check.unknown.length
    ? [`Paramètres ignorés (inconnus dans cette version) : ${check.unknown.join(', ')}`]
    : [];
  const changes = [];
  for (const [key, nextVal] of Object.entries(check.values)) {
    const field = FIELD_MAP.get(key);
    if (!field) continue;
    const prev = getSetting(key);
    if (field.secret) {
      if (nextVal !== prev) {
        changes.push({ key, label: field.label, before: prev ? REDACTED_MARKER : '', after: nextVal ? REDACTED_MARKER : '', secret: true });
      }
    } else if (!valuesEqual(prev, nextVal)) {
      changes.push({ key, label: field.label, before: prev, after: nextVal });
    }
  }
  return { ok: check.ok, errors: check.errors, warnings, changes, unknown: check.unknown };
}

/** Importe un fichier JSON validé. */
export function importConfig(payload, actor) {
  const rawSettings = payload && payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
    ? payload.settings
    : payload;
  const res = updateSettings(rawSettings, actor, { action: 'import', allowUnknown: true });
  return res;
}

/** Historique d'audit des modifications de configuration. */
export function listHistory(limit = 30) {
  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const rows = q.all(
    'SELECT uuid, action, actor_name, changes, created_at FROM config_history ORDER BY id DESC LIMIT ?',
    safeLimit
  );
  return rows.map((r) => ({
    id: r.uuid,
    action: r.action,
    actorName: r.actor_name,
    changes: jsonParse(r.changes, {}),
    createdAt: r.created_at,
  }));
}

/** Revient à l'état non-secret enregistré dans une entrée d'audit. */
export function rollbackConfig(entryUuid, actor) {
  const row = q.one('SELECT snapshot FROM config_history WHERE uuid = ?', String(entryUuid));
  if (!row) throw new HttpError(404, 'Entrée d’historique introuvable.');
  const snapshot = jsonParse(row.snapshot, null);
  if (!snapshot || typeof snapshot !== 'object') {
    throw new HttpError(400, 'Instantané invalide ou corrompu.');
  }
  return updateSettings(snapshot, actor, { action: 'rollback', allowUnknown: true });
}

/** État complet retourné par GET /api/admin/config. */
export function adminConfigPayload() {
  return {
    schema: publicSchema(),
    settings: allSettings(),
    secrets: secretsStatus(),
    version: getConfigVersion(),
    history: listHistory(30),
  };
}
