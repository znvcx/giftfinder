// Lecture centralisée et application à chaud de la configuration publique.
// Supporte un mode prévisualisation (brouillon) utilisé par le panneau d'administration.
import { state } from './state.js';

let previewOverrides = null;

export function getCfg(key, fallback) {
  if (previewOverrides && Object.hasOwn(previewOverrides, key)) {
    return previewOverrides[key];
  }
  const cfg = state.about?.config;
  if (cfg && Object.hasOwn(cfg, key)) return cfg[key];
  return fallback;
}

export function isPreviewActive() {
  return previewOverrides !== null;
}

export function setPreviewConfig(overrides) {
  previewOverrides = overrides ? { ...overrides } : null;
  applyRuntimeConfig();
  window.dispatchEvent(new CustomEvent('gf:config-changed', { detail: { preview: isPreviewActive() } }));
}

export function clearPreviewConfig() {
  if (previewOverrides === null) return;
  previewOverrides = null;
  applyRuntimeConfig();
  window.dispatchEvent(new CustomEvent('gf:config-changed', { detail: { preview: false } }));
}

function isValidHex(c) {
  return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
}

/** Applique les paramètres visuels et le bandeau d'annonce directement dans le DOM. */
export function applyRuntimeConfig() {
  const root = document.documentElement;
  const theme = root.dataset.theme === 'clair' ? 'clair' : 'sombre';
  const darkAccent = getCfg('accentColorDark', '');
  const lightAccent = getCfg('accentColorLight', '');

  if (theme === 'sombre' && isValidHex(darkAccent)) {
    root.style.setProperty('--action', darkAccent);
  } else if (theme === 'clair' && isValidHex(lightAccent)) {
    root.style.setProperty('--action', lightAccent);
  } else {
    root.style.removeProperty('--action');
  }

  const radiusScale = Number(getCfg('radiusScale', 1));
  if (Number.isFinite(radiusScale) && radiusScale !== 1) {
    root.style.setProperty('--radius-scale', String(Math.min(Math.max(radiusScale, 0), 2)));
  } else {
    root.style.removeProperty('--radius-scale');
  }

  const compact = !!getCfg('compactMode', false);
  root.toggleAttribute('data-compact', compact);

  // Mise à jour du nom dans le header / footer si présent.
  const name = getCfg('instanceName', state.about?.name || 'GiftFinder');
  document.querySelectorAll('.brand-name').forEach((el) => {
    if (el.textContent !== name) el.textContent = name;
  });

  // Bandeau d'annonce facultatif en haut de l'application.
  const enabled = !!getCfg('announcementEnabled', false);
  const text = String(getCfg('announcementText', '') || '').trim();
  let banner = document.getElementById('gf-announcement');
  if (enabled && text) {
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'gf-announcement';
      banner.className = 'cfg-announcement';
      banner.setAttribute('role', 'status');
      const appEl = document.getElementById('app');
      if (appEl) appEl.prepend(banner);
    }
    banner.textContent = text;
    banner.hidden = false;
  } else if (banner) {
    banner.hidden = true;
    banner.textContent = '';
  }

  // Bandeau discret indiquant que le mode prévisualisation brouillon est actif.
  let pBanner = document.getElementById('gf-preview-banner');
  if (isPreviewActive()) {
    if (!pBanner) {
      pBanner = document.createElement('div');
      pBanner.id = 'gf-preview-banner';
      pBanner.className = 'cfg-preview-pill';
      pBanner.textContent = 'Aperçu brouillon actif';
      document.body.append(pBanner);
    }
    pBanner.hidden = false;
  } else if (pBanner) {
    pBanner.hidden = true;
  }
}

window.addEventListener('gf:theme-changed', () => applyRuntimeConfig());
