import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { citatiLandingProblems } from './helpers/citati-landing-guard';

// Revizija C-04..C-08. Mutacije su u tests/gate-mutations-citati.test.ts.
const html = readFileSync(join(__dirname, '..', 'citati-i-literatura.html'), 'utf8').replace(/\r\n/g, '\n');

describe('citati-i-literatura.html landing', () => {
  it('cisti baseline: nema problema', () => {
    expect(citatiLandingProblems(html)).toEqual([]);
  });
});
