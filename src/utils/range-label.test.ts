import { expect, it } from 'vitest';
import { rangeLabel } from './helpers';

it('raspon bez jedne granice ne prikazuje 0 ni upitnik', () => {
  expect(rangeLabel(6000, 9000)).toBe('6.000-9.000');
  expect(rangeLabel(6000, null)).toBe('najmanje 6.000');
  expect(rangeLabel(undefined, 9000)).toBe('najviše 9.000');
});
