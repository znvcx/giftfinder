import test from 'node:test';
import assert from 'node:assert/strict';
import { criteriaLines } from '../src/lib/util.js';

test('les critères ignorent une puce laissée vide en fin de liste', () => {
  assert.deepEqual(criteriaLines('- Accoudoirs réglables\n- '), ['Accoudoirs réglables']);
});
