// Réglages de l'instance, modifiables par l'administration.
import { q } from '../db/index.js';
import { config } from '../config.js';
import { jsonParse } from '../lib/util.js';

const DEFAULTS = {
  instanceName: 'GiftFinder',
  allowRegistration: config.allowRegistration,
  // Appels à l'IA par personne et par jour sur les moteurs de l'instance (0 = illimité). Les admins n'ont pas de plafond.
  dailyQuota: 40,
  // Les personnes peuvent brancher leur propre clé IA (elle passe alors avant celles de l'instance, sans quota).
  userKeys: true,
  // Plafond de dépense mensuelle des moteurs de l'instance, en dollars (0 = aucun).
  monthlyBudget: 0,
};

export function getSetting(name) {
  const row = q.one('SELECT value FROM settings WHERE key = ?', name);
  return row ? jsonParse(row.value, DEFAULTS[name]) : DEFAULTS[name];
}
export function setSetting(name, value) {
  q.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', name, JSON.stringify(value));
}
export const allSettings = () => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, getSetting(k)]));
