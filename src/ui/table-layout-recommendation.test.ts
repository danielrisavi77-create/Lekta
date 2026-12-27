import { expect, test } from 'vitest';
import { tableLayoutRepairableItem } from './repair-items';

test('prijelom natpisa je preporuka i ne popravlja nedostajući naslov', () => {
  expect(tableLayoutRepairableItem({details:{tableLayoutTargets:[]}})).toEqual([]);
  const [item] = tableLayoutRepairableItem({details:{tableLayoutTargets:[1,6]}});
  expect(item.violated).toBe(false);
  expect(item.recommended).toBe(true);
  expect(item.matchKeys).toBeUndefined();
  expect(item.params).toEqual({tableLayoutTargets:[1,6]});
});
