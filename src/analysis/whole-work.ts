/**
 * Provjere cjeline rada (L10): jezgra (src/core) usporeduje ono sto rad sam navodi s njegovom gradom, a ovdje
 * se nalaz pretvara u zapis koji student vidi. Informativno: 0 bodova, bez utjecaja na ocjenu i popravak.
 *
 * Iskljucivanje: `settings.announcementCheck === false` i `settings.unreferencedCheck === false`. U samoj
 * jezgri isto rade `CoreRules.announcements` i `CoreRules.unreferencedElements`.
 */
import { checkAnnouncements, checkElements, coreDocFromParagraphs, type CoreDoc, type CoreFinding } from '../core/index.ts';
import { KIND_ELEMENT_BEZ_REFERENCE, type SubmissionFinding } from '../audits/submission-lint';
import { atParagraphs, issue, makeCheck, type Check } from '../scoring/checks';

type AnalyzedParagraph = { index: number; text: string; headingLevel?: number | null; numbered?: boolean; cell?: unknown };

export function wholeWorkDoc(paragraphs: readonly AnalyzedParagraph[]): CoreDoc {
  return coreDocFromParagraphs(paragraphs.map((p) => ({ index: p.index, text: p.text, headingLevel: p.headingLevel, numbered: p.numbered, inTable: !!p.cell })));
}

const TOPIC_NAMES: Readonly<Record<string, string>> = { metodologija: 'metodologiju', rezultati: 'rezultate', rasprava: 'raspravu', zakljucak: 'zaključak' };

function sentence(f: CoreFinding): string {
  const v = f.values;
  if (f.id === 'announced-count') return `Uvod navodi da rad ima ${v.claimed} poglavlja, a u radu ih je prepoznato ${v.found}, računajući i uvod.`;
  if (f.id === 'announced-topic') return `Uvod najavljuje ${TOPIC_NAMES[String(v.topic)]} u ${v.number}. poglavlju, a u radu je to ${v.actual}. poglavlje.`;
  return `Uvod najavljuje ${v.number}. poglavlje, a u radu je prepoznato ${v.found} poglavlja, računajući i uvod.`;
}

/** Zapis "Najave u uvodu" samo kad postoji nalaz; bez nalaza provjera suti, jer sutnja nije potvrda. */
export function announcementChecks(doc: CoreDoc, settings: { announcementCheck?: boolean } | null | undefined): Check[] {
  if (settings?.announcementCheck === false) return [];
  const found = checkAnnouncements(doc);
  if (!found.length) return [];
  // `odlomak N` u opisu je sidro kojim sucelje vodi na mjesto nalaza (preview-anchors.ts).
  const places = [...new Set(found.map((f) => f.block))].map((n) => `odlomak ${n}`).join(', ');
  const detail = `${found.map(sentence).join(' ')} Provjerite najavu (${places}) ili naslove poglavlja.`;
  const place = atParagraphs(issue('info', 'structure', 'Provjerite najave poglavlja u uvodu', detail, 'Uvod'), found.map((f) => f.block));
  return [makeCheck('structure', 'Najave u uvodu', 'warn', 0, 0, `Najave koje se ne slažu s naslovima rada: ${found.length}`, place)];
}

const LABELS: Readonly<Record<string, string>> = { table: 'Tablica', figure: 'Slika', chart: 'Grafikon' };

/**
 * Nalazi "slika ili tablica se ne spominje u tekstu" dolaze iz jezgre umjesto iz submissionLinta, na istom mjestu
 * u rezultatu. Linter ne cita kratice, raspone, brojeve po poglavljima ni popis tablica, pa je i lazno javljao i propustao.
 */
export function withElementMentions(findings: readonly SubmissionFinding[], doc: CoreDoc, footnotes: readonly { text?: string }[], settings: { unreferencedCheck?: boolean } | null | undefined): SubmissionFinding[] {
  const rest = findings.filter((f) => f.kind !== KIND_ELEMENT_BEZ_REFERENCE);
  if (settings?.unreferencedCheck === false) return rest;
  const own = checkElements(doc, { elsewhere: footnotes.map((f) => String(f.text ?? '')) }).filter((f) => f.id === 'caption-unreferenced');
  const mine = own.map((f): SubmissionFinding => {
    const name = `${LABELS[String(f.values.kind)]} ${f.values.number}`;
    return { paragraphIndex: f.block ?? 0, kind: KIND_ELEMENT_BEZ_REFERENCE, severity: 'info', excerpt: name, message: `${name}: u tekstu nije pronađen spomen. Provjerite upućuje li tekst na taj prikaz.` };
  });
  return [...rest, ...mine].sort((a, b) => a.paragraphIndex - b.paragraphIndex);
}
