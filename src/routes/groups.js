import { Router } from 'express';
import { q } from '../db/index.js';
import { rateLimit } from '../lib/auth.js';
import { RELATIONS } from '../services/people.js';
import { ensureSelf } from '../services/circle.js';
import {
  listGroups,
  pendingGroupInvites,
  createGroup,
  renameGroup,
  addPersonToGroup,
  removePersonFromGroup,
  joinGroup,
  declineGroup,
  leaveGroup,
  deleteGroup,
} from '../services/groups.js';

export const router = Router();

function payload(user) {
  const self = ensureSelf(user);
  const people = q
    .all('SELECT p.uuid, p.name, p.self_user_id, m.relation FROM members m JOIN people p ON p.id = m.person_id WHERE m.user_id = ? ORDER BY m.pinned DESC, p.created_at', user.id)
    .map((p) => ({ id: p.uuid, name: p.name, relation: p.relation, relationLabel: RELATIONS[p.relation] || '', claimed: !!p.self_user_id }));
  return {
    groups: listGroups(user),
    invites: pendingGroupInvites(user),
    self: { id: self.uuid, name: self.name },
    people,
  };
}

router.get('/', (req, res) => res.json(payload(req.user)));

router.post('/', (req, res) => {
  rateLimit(`group:${req.user.id}`, 30, 3600_000);
  const group = createGroup(req.user, req.body);
  res.status(201).json({ group, ...payload(req.user) });
});

router.patch('/:id', (req, res) => {
  const group = renameGroup(req.user, req.params.id, req.body.name);
  res.json({ group, ...payload(req.user) });
});

router.post('/:id/people', (req, res) => {
  const group = addPersonToGroup(req.user, req.params.id, req.body.personId);
  res.json({ group, ...payload(req.user) });
});

router.delete('/:id/people/:personId', (req, res) => {
  const group = removePersonFromGroup(req.user, req.params.id, req.params.personId);
  res.json({ group, ...payload(req.user) });
});

router.post('/:id/join', (req, res) => {
  const group = joinGroup(req.user, req.params.id, req.body);
  res.json({ group, ...payload(req.user) });
});

router.post('/:id/decline', (req, res) => {
  declineGroup(req.user, req.params.id);
  res.json(payload(req.user));
});

router.post('/:id/leave', (req, res) => {
  leaveGroup(req.user, req.params.id);
  res.json(payload(req.user));
});

router.delete('/:id', (req, res) => {
  deleteGroup(req.user, req.params.id);
  res.json(payload(req.user));
});
