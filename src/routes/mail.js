// Routes liées aux notifications par e-mail (pages de confirmation/désinscription et réglages utilisateur).
import { Router } from 'express';
import { rateLimit } from '../lib/auth.js';
import { mailSettings } from '../services/mail.js';
import {
  confirmWithToken,
  getMailStatus,
  mailAvailable,
  requestMailMode,
  unsubscribeWithToken,
} from '../services/mail-notify.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function page(res, status, title, message) {
  const home = mailSettings().publicUrl;
  res
    .status(status)
    .type('html')
    .send(
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;line-height:1.5"><h1 style="font-size:1.4rem">${esc(title)}</h1><p>${esc(message)}</p>${home ? `<p><a href="${esc(home)}/">Retour à l’application</a></p>` : ''}</body></html>`
    );
}

/** Pages ouvertes depuis un e-mail, sans connexion : à monter avant l'authentification, sous /api/mail. */
export const mailPublicRouter = Router();
mailPublicRouter.get('/unsubscribe', (req, res) => {
  const id = Number(req.query.u);
  if (!unsubscribeWithToken(id, req.query.t)) {
    return page(res, 400, 'Lien invalide', 'Ce lien de désinscription n’est pas valide.');
  }
  page(res, 200, 'Tu es désinscrit·e', 'Tu ne recevras plus de notifications par e-mail. Tu peux les réactiver quand tu veux dans tes réglages.');
});
mailPublicRouter.get('/confirm', (req, res) => {
  const id = Number(req.query.u);
  const mode = String(req.query.m);
  if (!confirmWithToken(id, mode, req.query.t)) {
    return page(res, 400, 'Lien invalide', 'Ce lien de confirmation n’est plus valable (l’adresse du compte a peut-être changé). Demande-le de nouveau depuis tes réglages.');
  }
  page(res, 200, 'C’est confirmé', mode === 'daily' ? 'Tu recevras un résumé par jour.' : 'Tu recevras les notifications par e-mail, regroupées si elles arrivent ensemble.');
});

/** Réglage de la personne connectée : à monter derrière l'authentification, sous /api/me/mail. */
export const mailMeRouter = Router();
mailMeRouter.get('/', (req, res) => {
  res.json(getMailStatus(req.user));
});
mailMeRouter.put('/', async (req, res) => {
  rateLimit(`mail-mode:${req.user.id}`, 6, 60 * 60_000);
  res.json({ available: mailAvailable(), email: req.user.email, ...(await requestMailMode(req.user, String(req.body?.mode))) });
});
