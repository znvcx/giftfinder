// Lire la page d'un cadeau demandé : nom, prix, image et description, tels que le site les publie pour
// les moteurs de recherche (données structurées schema.org, sinon balises Open Graph).
//
// La page est une donnée étrangère : taille plafonnée, analyse en temps borné, texte nettoyé, image copiée
// après vérification de son vrai format.
import { HttpError, cleanText, jsonParse, norm, truncate } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { fetchPublic } from '../lib/net.js';

/** Adresse http(s) écrite par quelqu'un, « https:// » facultatif. null si vide. */
export function cleanUrl(v) {
  const raw = String(v ?? '').trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new HttpError(400, 'Ce lien n’est pas une adresse valide.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname.includes('.')) throw new HttpError(400, 'Ce lien n’est pas une adresse valide.');
  if (url.href.length > 2000) throw new HttpError(400, 'Ce lien est trop long.');
  return url.href;
}
export const siteOf = (url) => new URL(url).hostname.replace(/^www\./, '');

/** Vrai si le texte ressemble à une adresse web (et non à un nom d'objet comme « Node.js »). */
export const looksLikeUrl = (v) => {
  const s = String(v ?? '').trim();
  return /^https?:\/\/\S+$/i.test(s) || /^www\.[^\s/]+\.\S+$/i.test(s) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/\S+$/i.test(s);
};

/** « 24,90 € », « 1 299.00 », 24.9 → nombre. null si ce n'est pas un prix. */
export function parsePrice(v) {
  let n = v;
  if (typeof v !== 'number') {
    const m = /^[^\d-]{0,5}(\d[\d\s.,'’]*)\D{0,5}$/.exec(cleanText(v, 40));
    if (!m) return null;
    const digits = m[1].replace(/[\s'’]/g, '').replace(/[.,]+$/, '');
    const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','));
    const single = last >= 0 && digits.indexOf(digits[last]) === last;
    const mixed = digits.includes('.') && digits.includes(',');
    // Un seul séparateur suivi de trois chiffres sépare les milliers : « 1.299 ».
    const decimal = single && (mixed || digits.length - last - 1 !== 3);
    n = Number(decimal ? `${digits.slice(0, last).replace(/[.,]/g, '')}.${digits.slice(last + 1)}` : digits.replace(/[.,]/g, ''));
  }
  return Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n * 100) / 100 : null;
}

// ---------------------------------------------------------------- lecture du HTML

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…', reg: '®', trade: '™',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', oelig: 'œ', Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç',
};
const decode = (s) =>
  String(s).replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (all, hex, dec, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : all;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

/** Texte d'une page : sans balises ni entités (certains sites les doublent), sur une ligne. */
const plain = (v, max) => {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const s = decode(decode(String(v).slice(0, 4000))).replace(/<[^<>]{0,500}>/g, ' ').replace(/\s+/g, ' ');
  return truncate(cleanText(s, 4000), max);
};

/** Balises d'un nom donné : attributs, et position de la fin. Nombre et longueur bornés. */
function tags(html, name, max) {
  const out = [];
  const open = new RegExp(`<${name}(?=[\\s>])`, 'gi');
  for (let n = 0, m; n < max && (m = open.exec(html)); n++) {
    const start = m.index + m[0].length;
    const attrs = {};
    for (const a of html.slice(start, start + 2500).matchAll(/([^\s"'<>/=]{1,40})\s{0,5}=\s{0,5}(?:"([^"]*)"|'([^']*)'|([^\s"'>]{1,500}))|>/g)) {
      if (a[0] === '>') {
        out.push({ attrs, end: start + a.index + 1 });
        break;
      }
      attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4];
    }
  }
  return out;
}

const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const isObj = (v) => !!v && typeof v === 'object';
const PRODUCT = /(^|\/)(Product|ProductGroup|ProductModel|IndividualProduct|Book|VideoGame)$/;

/** Premier produit décrit par les données structurées de la page. */
function findProduct(html) {
  const queue = [];
  for (const { attrs, end } of tags(html, 'script', 300)) {
    if (!/^application\/ld\+json/i.test(attrs.type || '')) continue;
    const length = html.slice(end).search(/<\/script/i);
    if (length < 0) break;
    queue.push(...list(jsonParse(html.slice(end, end + length).replace(/[\u0000-\u001f]/g, ' '), null)).slice(0, 200));
  }
  for (let i = 0; i < queue.length && i < 1000; i++) {
    const node = queue[i];
    if (!isObj(node)) continue;
    if (list(node['@type']).some((t) => PRODUCT.test(t))) return node;
    queue.push(...list(node['@graph']).slice(0, 200), ...list(node.mainEntity).slice(0, 20));
  }
  return null;
}

function offerOf(product) {
  const offers = [product, ...list(product.hasVariant).slice(0, 20)].filter(isObj).flatMap((x) => list(x.offers).slice(0, 20)).filter(isObj);
  for (const o of [...offers, ...offers.flatMap((x) => list(x.offers).slice(0, 20))].filter(isObj)) {
    for (const s of [o, ...list(o.priceSpecification).slice(0, 5)].filter(isObj)) {
      const price = parsePrice(s.price ?? s.lowPrice);
      if (price) return { price, currency: s.priceCurrency || o.priceCurrency };
    }
  }
  return null;
}

const BLOCKED = /^(just a moment|un instant|access denied|acc[eè]s refus[eé]|attention required|robot check|are you a robot|captcha|pardon our interruption|(403|404|erreur|error)\b)/i;

/** Nom tiré des balises de la page, sans celui du site : « Catan | Boutique » devient « Catan ». */
function pageTitle(html, get, pageUrl) {
  const tag = tags(html, 'title', 1)[0];
  let title = plain(get('og:title', 'twitter:title') || (tag ? html.slice(tag.end, tag.end + 1000).split('</')[0] : ''), 300);
  // Amazon et Steam habillent le nom de l'objet : rayon, promotion du jour.
  title = title.replace(/ ?: Amazon\.[a-z.]{2,8}\b.*$/i, '').replace(/^(?:Économisez|Save) \d+ ?% (?:sur|on) (?=.+ (?:sur|on) Steam$)/i, '').replace(/ (?:sur|on) Steam$/, '');
  const host = siteOf(pageUrl);
  const names = [plain(get('og:site_name'), 80), host, host.split('.').at(-2)].filter(Boolean).map(norm);
  const cut = Math.max(...[' | ', ' - ', ' – ', ' — ', ' : '].map((s) => title.lastIndexOf(s)));
  if (cut > 0 && names.includes(norm(title.slice(cut + 3)))) title = title.slice(0, cut).trim();
  return names.includes(norm(title)) || BLOCKED.test(title) ? '' : truncate(title, 140);
}

/** Ce qu'une page dit du cadeau. images : adresses candidates, la meilleure d'abord. null si elle n'en dit rien. */
export function parsePage(html, pageUrl) {
  const meta = new Map();
  for (const { attrs } of tags(html, 'meta', 300)) {
    const key = String(attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    if (key && attrs.content && !meta.has(key)) meta.set(key, attrs.content);
  }
  const get = (...keys) => keys.map((k) => meta.get(k)).find(Boolean);
  const product = findProduct(html) || {};
  let title = plain(product.name, 140);
  // « HomePod mini 2 » : la marque, donnée à part, aide à retrouver l'objet.
  const brand = plain(list(product.brand).map((b) => (isObj(b) ? b.name : b))[0], 40);
  if (title && brand && !norm(title).includes(norm(brand))) title = truncate(`${brand} ${title}`, 140);
  title ||= pageTitle(html, get, pageUrl);
  if (!title) return null;

  const offer = offerOf(product) || {
    price: parsePrice(get('product:sale_price:amount', 'product:price:amount', 'og:price:amount', 'price')),
    currency: get('product:sale_price:currency', 'product:price:currency', 'og:price:currency', 'pricecurrency'),
  };
  const currency = String(offer.currency || '').toUpperCase();
  // Un prix sans devise ne dit pas grand-chose : mieux vaut le laisser à écrire.
  const priced = !!offer.price && /^[A-Z]{3}$/.test(currency);

  // Amazon ne publie pas d'image pour les autres sites : la photo principale porte cet attribut.
  const hires = tags(html, 'img', 300).find((t) => t.attrs['data-old-hires']);
  const images = [];
  for (const raw of [...list(product.image).slice(0, 2).map((i) => (isObj(i) ? i.url || i.contentUrl : i)), get('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'image'), hires?.attrs['data-old-hires']]) {
    if (typeof raw !== 'string' || !raw || raw.length > 3000) continue;
    const src = URL.parse(decode(raw), pageUrl);
    if (src && ['http:', 'https:'].includes(src.protocol) && !images.includes(src.href)) images.push(src.href);
  }
  const details = plain(product.description, 220) || plain(get('og:description', 'description'), 220);
  return { title, details: norm(details) === norm(title) ? '' : details, price: priced ? offer.price : null, currency: priced ? currency : null, images };
}

/** Format réel d'une image, lu dans ses premiers octets. Le SVG, qui peut contenir du code, est refusé. */
export function imageType(b) {
  const at = (from, to) => b.toString('latin1', from, to);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (at(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (/^GIF8[79]a/.test(at(0, 6))) return 'image/gif';
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP') return 'image/webp';
  if (/^ftypavi[fs]/.test(at(4, 12))) return 'image/avif';
  return null;
}

function decodeBody({ type, body }) {
  const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] || /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(body.toString('latin1', 0, 4096))?.[1] || 'utf-8';
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return body.toString('utf8');
  }
}

/** Lit la page et copie son image. options : réglages de fetchPublic, pour les tests. */
export async function readPage(url, options = {}) {
  const page = await fetchPublic(url, { accept: 'text/html,application/xhtml+xml', maxBytes: 3 * 1024 * 1024, truncate: true, ...options });
  if (page.type && !/html/.test(page.type)) throw new Error('ce n’est pas une page');
  const found = parsePage(decodeBody(page), page.url.href);
  if (!found) throw new Error('la page ne décrit rien');
  const { images, ...info } = found;
  let image = null;
  for (const src of images.slice(0, 2)) {
    const file = await fetchPublic(src, { accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif', timeout: 5000, maxBytes: 3 * 1024 * 1024, ...options }).catch(() => null);
    const type = file && imageType(file.body);
    if (type) {
      image = { type, data: file.body };
      break;
    }
  }
  return { ...info, image };
}

// Entre l'aperçu et l'enregistrement, la page n'est lue qu'une fois. Chacun a sa copie, pour ne rien
// laisser deviner de ce que d'autres ont collé.
const recent = new Map();
const KEEP = 10 * 60_000;

export async function readLink(user, url) {
  const key = `${user.id} ${url}`;
  const hit = recent.get(key);
  if (hit && Date.now() - hit.at < KEEP) return hit.page;
  rateLimit(`link:${user.id}`, 60, 3600_000, 'Beaucoup de liens à la fois : réessaie dans un moment.');
  const page = readPage(url);
  recent.delete(key);
  recent.set(key, { at: Date.now(), page });
  if (recent.size > 20) recent.delete(recent.keys().next().value);
  page.catch((err) => {
    recent.delete(key);
    console.error('[lien]', siteOf(url), err.message);
  });
  return page;
}
setInterval(() => {
  for (const [k, e] of recent) if (Date.now() - e.at >= KEEP) recent.delete(k);
}, KEEP).unref();
