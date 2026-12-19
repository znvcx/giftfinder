// Requêtes sortantes vers des URL fournies par l'utilisateur (serveur IA compatible OpenAI, lien d'un cadeau) :
// protection SSRF, redirections vérifiées, taille plafonnée.
import dns from 'node:dns';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream';
import { config } from '../config.js';
import { HttpError } from './util.js';

// Nom et version, sans adresse : des boutiques (digitec.ch, galaxus.ch) coupent la connexion d'un client qui joint un lien.
const UA = `GiftFinder/${JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version}`;
const PRIVATE_MSG = 'Les adresses du réseau local ne sont pas autorisées sur ce serveur.';
const PUBLIC_HTTP_MSG = 'Les adresses publiques doivent utiliser https://.';

const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(addr, prefix, 'ipv4');
for (const [addr, prefix] of [
  // Les IPv4 encapsulées (::ffff:7f00:1 = 127.0.0.1) sont vérifiées d'office par BlockList contre les règles IPv4.
  ['::', 96], // ::, ::1 et IPv4-compatibles (::127.0.0.1)
  ['64:ff9b::', 96], // NAT64
  ['64:ff9b:1::', 48], // NAT64 local
  ['2001::', 32], // Teredo
  ['2002::', 16], // 6to4
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) blocked.addSubnet(addr, prefix, 'ipv6');

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return blocked.check(ip, 'ipv4');
  if (net.isIPv6(ip)) return blocked.check(ip, 'ipv6');
  return true;
}

/** Valide une URL http(s) dont le domaine ne mène pas au réseau interne. Renvoie l'objet URL. */
export async function assertPublicUrl(raw, allowPrivate = config.allowPrivateUrls) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "Cette adresse n'est pas une URL valide.");
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new HttpError(400, 'Seules les adresses http et https sont acceptées.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol === 'http:' && !allowPrivate) {
    if (net.isIP(host) && isPrivateIp(host)) throw new HttpError(400, PRIVATE_MSG);
    throw new HttpError(400, PUBLIC_HTTP_MSG);
  }
  if (allowPrivate && url.protocol === 'https:') return url;
  let addrs;
  try {
    addrs = await dns.promises.lookup(host, { all: true });
  } catch {
    throw new HttpError(400, `Le domaine ${url.hostname} est introuvable.`);
  }
  if (!allowPrivate && addrs.some((a) => isPrivateIp(a.address))) throw new HttpError(400, PRIVATE_MSG);
  if (url.protocol === 'http:' && addrs.some((a) => !isPrivateIp(a.address))) throw new HttpError(400, PUBLIC_HTTP_MSG);
  return url;
}

/**
 * Résolution DNS au moment de la connexion : l'adresse réellement utilisée est revérifiée.
 * Sans cela, un domaine pourrait répondre « adresse publique » à la vérification puis
 * « 127.0.0.1 » à la connexion (rebinding DNS).
 */
function makeLookup(protocol, allowPrivate) {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
      if (err) return callback(err);
      if (!allowPrivate && addrs.some((a) => isPrivateIp(a.address))) return callback(new HttpError(400, PRIVATE_MSG));
      if (protocol === 'http:' && addrs.some((a) => !isPrivateIp(a.address))) return callback(new HttpError(400, PUBLIC_HTTP_MSG));
      if (options.all) return callback(null, addrs);
      callback(null, addrs[0].address, addrs[0].family);
    });
  };
}

function request(url, { method = 'GET', headers = {}, body, signal, allowPrivate = config.allowPrivateUrls }) {
  const mod = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(url, { method, headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate, br', ...headers }, lookup: makeLookup(url.protocol, allowPrivate), signal }, resolve);
    req.on('error', reject);
    req.end(body);
  });
}

function decoded(res) {
  const decoder = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[
    String(res.headers['content-encoding'] || '').toLowerCase()
  ];
  if (!decoder) return res;
  const out = decoder();
  pipeline(res, out, () => {});
  return out;
}

/** Corps de la réponse, plafonné. truncate : au-delà, garde le début au lieu d'échouer. */
async function readCapped(res, max, truncate = false) {
  if (!truncate && Number(res.headers['content-length']) > max) {
    res.destroy();
    throw new Error('réponse trop volumineuse');
  }
  const chunks = [];
  let size = 0;
  // La limite porte sur le contenu décompressé : une petite archive ne peut pas exploser en mémoire.
  for await (const chunk of decoded(res)) {
    size += chunk.length;
    if (size > max && truncate) {
      chunks.push(chunk.subarray(0, max - size + chunk.length));
      break;
    }
    if (size > max) {
      res.destroy();
      throw new Error('réponse trop volumineuse');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Requête protégée vers un serveur choisi par l'utilisateur (moteur « compatible OpenAI ») :
 * adresse revérifiée à la connexion (rebinding DNS), aucune redirection suivie (elle emporterait
 * la clé API ailleurs), réponse plafonnée. Renvoie un objet proche de Response (ok, status, json…).
 */
export async function safeRequest(raw, { method = 'POST', headers = {}, body, timeout = 90_000, maxBytes = 2 * 1024 * 1024 } = {}) {
  const signal = AbortSignal.timeout(timeout);
  const target = await assertPublicUrl(String(raw));
  const length = body === undefined ? {} : { 'Content-Length': Buffer.byteLength(body) };
  const res = await request(target, { method, headers: { ...headers, ...length }, body, signal });
  const status = res.statusCode;
  if (status >= 300 && status < 400) {
    res.resume();
    throw new Error(`redirection refusée (${status})`);
  }
  const text = (await readCapped(res, maxBytes)).toString('utf8');
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: res.statusMessage || '',
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

/**
 * Lit une page ou une image publique dont l'adresse vient d'un utilisateur. Rien sur lui n'est envoyé.
 * Les redirections sont suivies, chaque étape étant revérifiée. Le réseau local reste interdit, même quand
 * l'instance l'autorise pour ses moteurs IA : le contenu lu ici est montré à qui a donné l'adresse.
 */
export async function fetchPublic(raw, { accept = '*/*', timeout = 8000, maxBytes = 2 * 1024 * 1024, truncate = false, allowPrivate = false } = {}) {
  const signal = AbortSignal.timeout(timeout);
  let next = String(raw);
  for (let hop = 0; hop < 6; hop++) {
    if (!allowPrivate) next = next.replace(/^http:/i, 'https:');
    const url = await assertPublicUrl(next, allowPrivate);
    const res = await request(url, { headers: { Accept: accept, 'Accept-Language': 'fr,en;q=0.5' }, signal, allowPrivate });
    const { statusCode: status, headers } = res;
    if (status >= 300 && status < 400 && headers.location) {
      res.destroy();
      next = new URL(headers.location, url).href;
      continue;
    }
    if (status < 200 || status >= 300) {
      res.destroy();
      throw new Error(`réponse ${status}`);
    }
    return { url, type: String(headers['content-type'] || '').toLowerCase(), body: await readCapped(res, maxBytes, truncate) };
  }
  throw new Error('trop de redirections');
}
