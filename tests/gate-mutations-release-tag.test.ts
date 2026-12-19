// @vitest-environment node
/**
 * Mutacije garda oznake izdanja (tests/helpers/release-tag-workflow.ts) i svjezine docs/STANJE.md.
 * Svaka mutacija mijenja tekst STVARNE datoteke i trazi tocan popis problema; baseline je cist.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RELEASE_TAG_WORKFLOW_PATH, releaseTagWorkflowProblems } from './helpers/release-tag-workflow';
import { buildStanje, renderStanje, STANJE_PATH } from './helpers/stanje';

const SOURCE = readFileSync(RELEASE_TAG_WORKFLOW_PATH, 'utf8').replace(/\r\n?/g, '\n');
const STANJE = readFileSync(resolve(import.meta.dirname, '..', STANJE_PATH), 'utf8').replace(/\r\n?/g, '\n');

function mutiraj(from: string | RegExp, to: string, text = SOURCE): string {
  const out = text.replace(from, to);
  if (out === text) throw new Error(`mutacija nije nasla izvor: ${String(from)}`);
  return out;
}

describe('mutacije: oznaka izdanja', () => {
  it('baseline cisto', () => {
    expect(releaseTagWorkflowProblems(SOURCE)).toEqual([]);
  });

  it('tag na svaki push u master (bez cekanja zelenog checka) obara gard', () => {
    const m = mutiraj("  workflow_run:\n    workflows: [check]\n    types: [completed]\n    branches: [master]\n", '  push:\n    branches: [master]\n');
    expect(releaseTagWorkflowProblems(m)).toEqual([
      'okidaci nisu samo workflow_run i workflow_dispatch: push,workflow_dispatch',
      'workflow_run nije zavrsen check na masteru',
    ]);
  });

  it('job koji taguje i pao check (bez uvjeta na conclusion) obara gard', () => {
    const m = mutiraj(" && github.event.workflow_run.conclusion == 'success'", '');
    expect(releaseTagWorkflowProblems(m)).toEqual(['job tag se ne vrti samo na zeleni check iz pusha u master ili vlasnikov dispatch']);
  });

  it('dispatch bez provjere vlasnika obara gard', () => {
    const m = mutiraj(" && github.actor == 'danielrisavi77-create'\n      && github.triggering_actor == 'danielrisavi77-create')", ')');
    expect(releaseTagWorkflowProblems(m)).toEqual(['job tag se ne vrti samo na zeleni check iz pusha u master ili vlasnikov dispatch']);
  });

  it('contents: write na razini workflowa obara gard', () => {
    const m = mutiraj('permissions:\n  contents: read\n', 'permissions:\n  contents: write\n');
    expect(releaseTagWorkflowProblems(m)).toEqual(['workflow nema samo contents: read']);
  });

  it('uklonjena provjera zelenog check runa na SHA-u obara gard', () => {
    const m = mutiraj('&event=push&status=success', '&event=push');
    expect(releaseTagWorkflowProblems(m)).toEqual(['nema faze check']);
  });

  it('uklonjena provjera potomka zadnjeg taga (tag unatrag po povijesti) obara gard', () => {
    const m = mutiraj(/ {10}if \[ -n "\$last" \] && ! git merge-base[^\n]*\n(?:[^\n]*\n)*? {10}fi\n/, '');
    expect(releaseTagWorkflowProblems(m)).toEqual(['nema faze potomak']);
  });

  it('tag i kad plan ne da tag obara gard', () => {
    const m = mutiraj("        if: steps.plan.outputs.tag != ''\n", '');
    expect(releaseTagWorkflowProblems(m)).toEqual(['tag se stavlja i kad plan ne da tag']);
  });

  it('checkout koji sprema vjerodajnice obara gard', () => {
    const m = mutiraj('          persist-credentials: false\n', '');
    expect(releaseTagWorkflowProblems(m)).toEqual(['checkout sprema vjerodajnice']);
  });

  it('paketi pravila bez uploada kao asset releasea obaraju gard (L3)', () => {
    const m = mutiraj(/\n {10}gh release upload "\$TAG"[^\n]*/, '');
    expect(releaseTagWorkflowProblems(m)).toEqual(['nema faze upload']);
  });

  it('paketi s vrha mastera umjesto oznacenog commita obaraju gard (L3)', () => {
    const m = mutiraj('git worktree add --detach "$RUNNER_TEMP/izvor" "$SHA"', 'git worktree add --detach "$RUNNER_TEMP/izvor" origin/master');
    expect(releaseTagWorkflowProblems(m)).toEqual(['nema faze paketi']);
  });

  it('paketi pravila i kad plan ne da tag obaraju gard (L3)', () => {
    const m = mutiraj(/(- name: Paketi pravila uz izdanje\n {8})if: steps\.plan\.outputs\.tag != ''\n {8}/, '$1');
    expect(releaseTagWorkflowProblems(m)).toEqual(['paketi pravila se objavljuju i kad plan ne da tag']);
  });

  it('paketi pravila prije stvaranja releasea obaraju gard (L3)', () => {
    const block = SOURCE.slice(SOURCE.indexOf('      # L3 (DAN-1630)'));
    const bez = SOURCE.replace(block, '');
    const m = bez.replace('      - name: Oznaka i release\n', `${block.trimEnd()}\n\n      - name: Oznaka i release\n`);
    expect(m).not.toBe(SOURCE);
    expect(releaseTagWorkflowProblems(m)).toEqual(['faza paketi dolazi prije prethodne', 'faza upload dolazi prije prethodne']);
  });
});

describe('mutacije: svjezina docs/STANJE.md', () => {
  it('baseline cisto', () => {
    expect(STANJE).toBe(renderStanje(buildStanje()));
  });

  it('zastarjela brojka fixera u commitanoj datoteci obara provjeru', () => {
    const m = mutiraj(/(Fixera \(`FIXER_IDS`, `src\/repair\/apply-fixers\.ts`\): )\d+\./, '$1999.', STANJE);
    expect(m).not.toBe(renderStanje(buildStanje()));
  });

  it('promijenjen izvor (jedan profil vise) mijenja render, pa commitana datoteka pada', () => {
    const s = buildStanje();
    const vise = { ...s, profili: { ...s.profili, ukupno: s.profili.ukupno + 1 } };
    expect(renderStanje(vise)).not.toBe(STANJE);
  });
});
