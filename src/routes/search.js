// Route de recherche globale.
import { Router } from 'express';
import { searchAll } from '../services/search.js';

export const router = Router();

router.get('/search', (req, res) => {
  res.json({ results: searchAll(req.user, req.query.q) });
});
