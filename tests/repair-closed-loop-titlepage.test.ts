// @vitest-environment node
/**
 * Closed-loop provjera title-page-fixer-a (profilno-ovisan preko 198 institucijskih predlozaka -
 * vidi plan prosirenja, Batch 4). buildTitlePageRepairPlan (src/analysis/title-page-repair.ts)
 * radi SAMO kad je template.status==='verified' I template.provenance.status==='official' I
 * profile.checkTitlePage===true - danas je to jedino FPZG (19 profila, svi unitId='fpzg').
 * Od 4 FPZG predloska (doctoral/final/graduate/specialist), 'final' i 'doctoral' su
 * provenance:'derived' (plan uvijek null); SAMO 'graduate' i 'specialist' su 'official'. Uzorak
 * je zato ogranicen na ta dva stvarna, razlicita predloska unutar jedine institucije koja ovo
 * danas ima bodovano - ne 5-8 kako je prvotni plan pretpostavljao (ta pretpostavka o siroj
 * stvarnoj varijaciji nije se pokazala tocnom).
 */
import { describe, it } from 'vitest';
import { titlePageRepairableItem } from '../src/ui/repair-items';
import { findTitlePageTemplate, ensureTemplatesHeavy } from '../src/title-pages/template-loader';
import { packageDoc, paragraph, documentXml } from './helpers/repair-templates';
import { runClosedLoopCase } from './helpers/closed-loop-runner';

const WORD_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const stylesXml = `<w:styles ${WORD_NS}><w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`;

// Nepotpuna naslovnica bez ustanove i vrste rada (zadnji redak nosi w:br type="page" da firstPageParagraphs
// prepozna kraj prve stranice kao "confident"), zatim Uvod na drugoj stranici.
const FRONT = ['Studentica: Ana Primjer', 'Sveučilišni diplomski studij politologije', 'Ustavno sudovanje', 'Mentorica: prof. dr. sc. Iva Uzorak', 'Zagreb, rujan 2026.'];
const brokenBody = `${paragraph(FRONT[0])}${paragraph(FRONT[1])}${paragraph(FRONT[2], 'Heading1')}${paragraph(FRONT[3])}<w:p><w:r><w:t>${FRONT[4]}</w:t><w:br w:type="page"/></w:r></w:p>${paragraph('Uvod', 'Heading1')}${paragraph('Tijelo teksta rada nakon naslovnice.')}`;

const CASES: Array<{ profileId: string; level: string }> = [
  { profileId: 'fpzg-politologija-diplomski', level: 'graduate' },
  { profileId: 'fpzg-specijalisticki-odnosi-s-javnoscu', level: 'specialist' },
];

describe('Repair Engine closed-loop: title-page-fixer (sluzbeni FPZG predlosci)', () => {
  it.each(CASES)('$profileId ($level predlozak): naslovnica se regenerira prema sluzbenom rasporedu', async ({ profileId, level }) => {
    await ensureTemplatesHeavy();
    const template = findTitlePageTemplate('fpzg', level);
    await runClosedLoopCase({
      label: `title-page/${profileId}`,
      profileId,
      buildBrokenDocx: () => packageDoc({ documentXml: documentXml(brokenBody), stylesXml }),
      buildItems: (before, p) => titlePageRepairableItem(before, p, template),
      // Fixer REGENERIRA cijelu omedjenu prvu stranicu prema sluzbenom rasporedu - ocekivana
      // promjena teksta: redci predloska se dodaju, a svaki postojeci mora ostati (isResolved).
      allowTextChange: true,
      targetTitles: [],
      // Dokaz uspjeha: regenerirana prva stranica sadrzi sluzbeni element predloska (naziv
      // sveucilista) koji nepotpuni ulaz nije imao, i svaki redak koji jest.
      isResolved: (after) => {
        const front = (after?.preview?.paragraphs ?? []).slice(0, 9).map((p: any) => p.text);
        return /sveučilište/i.test(front.slice(0, 4).join(' ')) && FRONT.every((line) => front.includes(line));
      },
    });
  }, 30000);
});
