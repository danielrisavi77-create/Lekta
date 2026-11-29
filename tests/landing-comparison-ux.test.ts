import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { landingUxProblems, type LandingSources } from './helpers/landing-ux';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const REAL: LandingSources = {
  usporedba: read('landing_usporedba.html'),
  benchmark: read('landing_benchmark.html'),
  notFound: read('public/404.html'),
};

// Revizija ux/w1-landing: cisti baseline izvrsenog garda. Mutacije: tests/gate-mutations-landing.test.ts.
describe('landing usporedba, benchmark i 404', () => {
  it('B-03, B-09 do B-12: stvarne stranice nemaju problema', () => {
    expect(landingUxProblems(REAL)).toEqual([]);
  });
});
