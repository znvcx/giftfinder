import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
fs.mkdirSync(dataDir, { recursive: true });

/**
 * Secret qui chiffre les clés des moteurs IA. Il vit à part de la base : une copie du dossier
 * de données ne doit pas livrer à la fois les clés chiffrées et de quoi les lire.
 */
function loadSecret() {
  if (process.env.APP_SECRET) {
    const secret = process.env.APP_SECRET.trim();
    if (!secret) throw new Error('APP_SECRET est vide : renseigne une valeur aléatoire d’au moins 32 caractères ou retire la variable.');
    if (secret.length < 32) console.warn('[config] APP_SECRET est court : utilise au moins 32 caractères aléatoires.');
    return secret;
  }
  const file = path.resolve(root, process.env.SECRET_FILE || '.secret');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
    console.log(`[config] Secret de chiffrement généré dans ${file}. Sauvegarde-le à part de la base.`);
  }
  const secret = fs.readFileSync(file, 'utf8').trim();
  if (!secret) throw new Error(`Le fichier de secret ${file} est vide : restaure sa valeur ou supprime-le pour en générer un nouveau.`);
  return secret;
}

const int = (v, d) => (Number.isFinite(Number.parseInt(v, 10)) ? Number.parseInt(v, 10) : d);
const bool = (v, d) => (v === undefined || v === '' ? d : ['true', '1', 'yes', 'on'].includes(String(v).toLowerCase()));

export const config = {
  root,
  dataDir,
  publicDir: path.join(root, 'public'),
  dbPath: path.join(dataDir, 'giftfinder.db'),
  host: process.env.HOST || '127.0.0.1',
  port: int(process.env.PORT, 3100),
  secret: loadSecret(),
  secureCookies: bool(process.env.SECURE_COOKIES, false),
  // Valeur de départ : l'administration peut ensuite ouvrir ou fermer les inscriptions.
  allowRegistration: bool(process.env.ALLOW_REGISTRATION, true),
  allowPrivateUrls: bool(process.env.ALLOW_PRIVATE_URLS, false),
  // Catalogue public des tarifs. Vide (PRICES_URL=) : aucun appel, les prix se saisissent à la main.
  pricesUrl: process.env.PRICES_URL ?? 'https://openrouter.ai/api/v1/models',
  // Mailgun : vide = adresses officielles selon la région choisie dans l'administration (la variable ne sert qu'aux tests).
  mailgunBase: (process.env.MAILGUN_BASE_URL || '').replace(/\/+$/, ''),
  // Statistiques communes (instances et comptes), envoyées seulement si l'administrateur dit oui. Vide : la question n'est pas posée.
  telemetryUrl: process.env.TELEMETRY_URL ?? 'https://ping.zrx.one/',
  // Code à saisir pour devenir administrateur en créant le premier compte.
  setupCode: process.env.SETUP_CODE || '',
  // Chemin public de l'application derrière le proxy (ex. /giftfinder). Limite aussi le cookie de session.
  basePath: '/' + (process.env.BASE_PATH || '').replace(/^\/+|\/+$/g, ''),
};
