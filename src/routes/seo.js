// Ce que lisent les moteurs de recherche et les aperçus de liens. Seule la page d'accueil est publique :
// le reste de l'application vit derrière la connexion, dans la partie « # » de l'adresse.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { config } from '../config.js';
import { getSetting } from '../services/settings.js';
import { mailSettings } from '../services/mail.js';

export const TAGLINE = 'idées de cadeaux personnalisées';
const DESCRIPTION = 'Trouve le bon cadeau pour Noël et les anniversaires : note ce que tes proches aiment toute l’année, reçois des idées qui leur ressemblent et évite les doublons.';

const template = readFileSync(path.join(config.publicDir, 'index.html'), 'utf8');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// L'adresse publique vient des réglages, jamais de l'en-tête Host : n'importe qui peut l'écrire.
const publicUrl = () => (/^https?:\/\/[^\s"<>]+$/i.test(mailSettings().publicUrl) ? mailSettings().publicUrl : '');

export function renderIndex() {
  const name = getSetting('instanceName') || 'GiftFinder';
  const title = `${name} : ${TAGLINE}`;
  const url = publicUrl() && `${publicUrl()}/`;
  const meta = (attr, key, value) => `<meta ${attr}="${key}" content="${esc(value)}">`;
  const data = { '@context': 'https://schema.org', '@type': 'WebApplication', name, description: DESCRIPTION, inLanguage: 'fr', applicationCategory: 'LifestyleApplication', operatingSystem: 'Web', ...(url && { url }) };
  const head = [
    meta('name', 'description', DESCRIPTION),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:locale', 'fr_FR'),
    meta('property', 'og:site_name', name),
    meta('property', 'og:title', title),
    meta('property', 'og:description', DESCRIPTION),
    // Les aperçus de liens exigent des adresses complètes : sans adresse publique, on s'en tient au texte.
    ...(url
      ? [
          `<link rel="canonical" href="${esc(url)}">`,
          meta('property', 'og:url', url),
          meta('property', 'og:image', `${url}icons/partage.png`),
          meta('property', 'og:image:width', '1200'),
          meta('property', 'og:image:height', '630'),
          meta('name', 'twitter:card', 'summary_large_image'),
        ]
      : []),
    `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
  ].join('\n  ');
  return template
    .replace(/<title>.*<\/title>/, () => `<title>${esc(title)}</title>`)
    .replace('<!-- seo -->', () => head);
}

export const router = Router();

router.get(['/', '/index.html'], (_req, res) => res.set('Cache-Control', 'no-cache').type('html').send(renderIndex()));

router.get('/robots.txt', (_req, res) => {
  const url = publicUrl();
  res.type('text').send(`User-agent: *\nAllow: /\n${url ? `Sitemap: ${url}/sitemap.xml\n` : ''}`);
});

router.get('/sitemap.xml', (_req, res) => {
  const url = publicUrl();
  if (!url) return res.status(404).end();
  return res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${esc(url)}/</loc></url></urlset>\n`);
});
