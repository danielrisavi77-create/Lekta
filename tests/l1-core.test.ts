// @vitest-environment node
/**
 * L1 (DAN-1629): provjere zajednicke jezgre nad modelom dokumenta. Slucajevi preneseni iz Ducturina
 * lekta-core/core.test.ts, da obje strane dijele isti ugovor ponasanja.
 */
import { describe, expect, it } from "vitest";
import { checkConsistency, checkContents, checkElements, checkHeadings, checkScope, checkSections, runCore } from "../src/core/index.ts";
import type { CoreBlock, CoreDoc } from "../src/core/index.ts";

const h = (text: string, level = 1): Omit<CoreBlock, "index"> => ({ kind: "heading", text, level });
const p = (text: string): Omit<CoreBlock, "index"> => ({ kind: "paragraph", text });
const doc = (...blocks: Omit<CoreBlock, "index">[]): CoreDoc => ({ blocks: blocks.map((b, index) => ({ ...b, index })) });
const ids = (f: readonly { id: string }[]) => f.map((x) => x.id);

describe("headings", () => {
  it("names a skipped level and a sub-heading with no parent, once per heading", () => {
    const f = checkHeadings(doc(h("Uvod", 2), h("Metode", 1), h("Podatci", 3)));
    expect(f.filter((x) => x.block === 0).map((x) => x.id)).toEqual(["orphan-level"]);
    expect(f.filter((x) => x.block === 2).map((x) => x.id)).toEqual(["skipped-level"]);
  });
  it("finds numbers typed out of order and a mix of numbered and plain headings", () => {
    const f = checkHeadings(doc(h("1. Uvod"), h("3. Metode"), h("Zaključak")));
    expect(ids(f)).toEqual(expect.arrayContaining(["mixed-numbering", "numbering-gap"]));
    expect(f.find((x) => x.id === "numbering-gap")?.values).toMatchObject({ number: "3", expected: "2" });
  });
  it("accepts sub-numbers that run under their parent, and says so", () => {
    expect(ids(checkHeadings(doc(h("1. Uvod"), h("1.1. Cilj", 2), h("1.2. Metode", 2), h("2. Zaključak"))))).toEqual(["headings-ok"]);
  });
  it("flags an empty heading and one deeper than the faculty allows; a document without headings is only a note", () => {
    expect(ids(checkHeadings(doc(h(" "), h("A", 2), h("B", 3), h("C", 4)), 3))).toEqual(expect.arrayContaining(["empty-heading", "too-deep"]));
    expect(checkHeadings(doc(p("Samo tekst."))).map((x) => [x.id, x.status])).toEqual([["no-headings", "info"]]);
  });
});

describe("required parts", () => {
  it("finds a part with or without its number, and reports the rest as missing", () => {
    const f = checkSections(doc(h("2. Sažetak"), h("Uvod")), ["Sažetak", "Uvod", "Zaključak", "Ključne riječi"]);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ id: "sections-missing", values: { names: "Zaključak, Ključne riječi", n: 2 } });
  });
  it("takes two matching headings for a doubt, never for a missing part", () => {
    const f = checkSections(doc(h("Sažetak"), h("Sažetak i ključne riječi")), ["Sažetak"]);
    expect(ids(f)).toEqual(["section-doubt"]);
    expect(f[0]?.status).toBe("info");
  });
  it("answers a list of sources by its usual names, and a body line that only starts with the word is not a part", () => {
    expect(ids(checkSections(doc(h("Popis literature")), ["Literatura"]))).toEqual(["sections-ok"]);
    expect(ids(checkSections(doc(p("Sažetak je ispod."), h("Uvod")), ["Sažetak"]))).toEqual(["sections-missing"]);
  });
  it("says nothing was asked when the faculty names no part", () => {
    expect(checkSections(doc(h("Uvod")), [])[0]).toMatchObject({ id: "sections-none", status: "none" });
  });
});

describe("scope", () => {
  const body = (n: number) => p(Array.from({ length: n }, () => "riječ").join(" "));
  it("counts the body and leaves the list of sources out", () => {
    const d = doc(h("Uvod"), body(100), h("Literatura"), body(500));
    expect(checkScope(d, 50, 150)[0]).toMatchObject({ id: "scope-ok", values: { n: 100 } });
    expect(checkScope(d, 200, null)[0]).toMatchObject({ id: "scope-short", values: { n: 100, missing: 100 } });
    expect(checkScope(d, null, 60)[0]).toMatchObject({ id: "scope-long", values: { over: 40 } });
  });
  it("is `none`, not fine, when the faculty gives no range", () => {
    expect(checkScope(doc(body(10)), null, null)[0]?.status).toBe("none");
  });
});

describe("contents", () => {
  it("finds a contents typed by hand and tells a long work about the automatic one", () => {
    const manual = doc(h("Sadržaj"), p("1. Uvod\t3"), p("2. Metode ........ 5"), h("Uvod"));
    expect(checkContents(manual)[0]).toMatchObject({ id: "contents-manual", values: { n: 2 }, block: 0 });
    expect(checkContents(doc(h("A"), h("B"), h("C"), h("D")))[0]?.id).toBe("contents-auto");
    expect(checkContents(doc(h("A")))[0]?.id).toBe("contents-short");
  });
  it("does not take a heading called Sadržaj with no page numbers for a typed contents", () => {
    expect(checkContents(doc(h("Sadržaj"), p("Uvod"), p("Metode")))[0]?.id).toBe("contents-short");
  });
});

describe("figures and tables", () => {
  it("reads the numbers, a repeat and a reference in any case", () => {
    const f = checkElements(doc(p("Kako pokazuje Tablica 1, a u Tablici 2 vidi se razlika."), p("Tablica 1. Prvi"), p("Tablica 3. Treći"), p("Slika 1. Grafikon"), p("Odlomak teksta između dvaju natpisa: bez njega bi isti broj značio dva dijela istoga elementa."), p("Slika 1. Opet")));
    expect(f.find((x) => x.id === "caption-number")?.values).toMatchObject({ kind: "table", number: "3", expected: 2 });
    expect(f.find((x) => x.id === "caption-duplicate")?.values).toMatchObject({ kind: "figure", number: "1" });
    expect(f.filter((x) => x.id === "caption-unreferenced").map((x) => x.values.number)).toEqual(expect.arrayContaining(["3", "1"]));
    expect(f.some((x) => x.id === "caption-unreferenced" && x.values.kind === "table" && x.values.number === "1")).toBe(false);
  });
  it("is `none` when the work has no captions", () => {
    expect(checkElements(doc(p("Tekst.")))[0]?.status).toBe("none");
  });
});

describe("consistency", () => {
  it("finds an abbreviation, an institution and an element label written two ways, and mixed heading languages", () => {
    const f = checkConsistency(doc(h("Uvod"), h("Conclusion"), p("EU i E.U. su isto. Hrvatski sabor je donio, a Hrvatski Sabor je rekao."), p("Tablica 1. A"), p("Vidi Tabela 2.")));
    expect(ids(f)).toEqual(expect.arrayContaining(["variants-abbreviation", "variants-element-label", "heading-language"]));
  });
  it("does not count one word in two cases as two spellings, and a clean text gives one line of its own", () => {
    expect(ids(checkConsistency(doc(p("Tablica 1. A"), p("vidi tablica 1.")))).includes("variants-element-label")).toBe(false);
    expect(ids(checkConsistency(doc(h("Uvod"), p("Običan tekst bez kratica."))))).toEqual(["consistency-ok"]);
  });
});

describe("runCore", () => {
  it("collects every area and counts the deviations", () => {
    const report = runCore(doc(h("Uvod"), p("Kratak tekst.")), { wordMin: 100, wordMax: null, requiredSections: ["Uvod", "Zaključak"] });
    // "references" nije u L1-A: navodi ovise o Lektinim citatnim vratima (zaseban korak).
    expect(new Set(report.findings.map((f) => f.area))).toEqual(new Set(["headings", "sections", "scope", "contents", "elements", "consistency"]));
    expect(report.deviations).toBe(2);
  });
});
