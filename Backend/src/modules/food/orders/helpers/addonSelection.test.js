import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAddonSelection } from './order-cart-items.helper.js';
import { planDefaults, serializeAddon } from '../../restaurant/services/restaurantAddon.service.js';
import { buildAddonGroups } from '../../restaurant/services/publicAddons.service.js';

const F = 'a'.repeat(24);
const G = 'b'.repeat(24);
const mk = (name, groupName, o = {}) => ({
  addonId: name, name, groupName, foodIds: [], isAvailable: true,
  groupMinSelect: 0, groupMaxSelect: 1, groupSortOrder: 0, ...o,
});
const run = (picked, all) => validateAddonSelection('Pizza', F, picked, all);

test('rejects add-on for another item or unavailable', () => {
  const other = mk('Cheese', 'Extras', { foodIds: [G] });
  assert.throws(() => run([other], [other]), /not available for Pizza/);
  const off = mk('Olive', 'Extras', { isAvailable: false });
  assert.throws(() => run([off], [off]), /unavailable/);
  const whole = mk('Dip', 'Extras', { groupMaxSelect: 2 });
  assert.doesNotThrow(() => run([whole], [whole]));
});

test('enforces group max and required min; ignores non-applicable groups', () => {
  const a = mk('A', 'Size', { groupMinSelect: 1 });
  const b = mk('B', 'Size', { groupMinSelect: 1 });
  assert.throws(() => run([a, b], [a, b]), /at most 1/);
  assert.throws(() => run([], [a, b]), /at least 1/);
  assert.doesNotThrow(() => run([a], [a, b]));
  const elsewhere = mk('C', 'Sauce', { groupMinSelect: 1, foodIds: [G] });
  assert.doesNotThrow(() => run([a], [a, b, elsewhere]));
  const free = [mk('X', ''), mk('Y', '')];
  assert.doesNotThrow(() => run(free, free));
});

test('default rule: single clears others, multi capped at maxSelect', () => {
  const sib = [{ id: '1', isDefault: true }, { id: '2', isDefault: false }];
  assert.deepEqual(planDefaults(sib, 1).clearIds, ['1']);
  assert.deepEqual(planDefaults(sib, 2).clearIds, []);
  assert.throws(() => planDefaults([{ id: '1', isDefault: true }, { id: '2', isDefault: true }], 2), /At most 2/);
});

test('serialize exposes isDefault/sortOrder; options sorted by sortOrder then name', () => {
  const s = serializeAddon({ id: 'x', draft: { name: 'N', price: 0 }, isDefault: true, sortOrder: 3 });
  assert.equal(s.isDefault, true);
  assert.equal(s.sortOrder, 3);
  assert.equal(s.price, 0);
  const g = buildAddonGroups([
    { name: 'B', sortOrder: 1, group: { name: 'G' } },
    { name: 'Z', sortOrder: 0, group: { name: 'G' } },
    { name: 'A', sortOrder: 1, group: { name: 'G' } },
  ]);
  assert.deepEqual(g[0].options.map((o) => o.name), ['Z', 'A', 'B']);
});
