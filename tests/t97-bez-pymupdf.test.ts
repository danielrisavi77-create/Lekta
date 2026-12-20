/**
 * Gard #210 (DAN-17): PyMuPDF je AGPL-3.0 ili komercijalna Artifex licenca, pa u repozitoriju ne smije biti
 * koristen kao ovisnost ni uvezen. Zamjena je pdfplumber + pdfminer.six (MIT) kroz scripts/lib/pdf_text.py.
 *
 * Gard PARSIRA pracene datoteke (.py, .txt, .yml, .yaml, .toml) i trazi UPOTREBU, ne rijec: uvoz
 * (`import fitz`, `from pymupdf import`), poziv (`fitz.open(`), liniju ovisnosti (`pymupdf==1.28.2`) i
 * `pip install ... pymupdf`. Povijesni komentar koji objasnjava zamjenu smije spomenuti PyMuPDF.
 *
 * Mutacije: sintetski sadrzaj sa svakim oblikom upotrebe mora pasti, a ciste zamjene (pdfplumber) proci.
 * Baseline: stvarno stablo ima nula pogodaka (i skup pracenih datoteka nije prazan).
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const EXT = /\.(py|txt|yml|yaml|toml)$/i;

const OBRASCI: Array<{ naziv: string; re: RegExp }> = [
  { naziv: 'uvoz', re: /^\s*(?:import|from)\s+(?:fitz|pymupdf)\b/im },
  { naziv: 'dinamicki uvoz', re: /(?:__import__|import_module)\(\s*['"](?:fitz|pymupdf)['"]/i },
  { naziv: 'poziv', re: /\b(?:fitz|pymupdf)\.(?:open|Document|Rect|Matrix)\b/ },
  { naziv: 'linija ovisnosti', re: /^\s*(?:pymupdf|pymupdf4llm)\s*(?:[=<>~!]=?|\[|;|#|$)/im },
  { naziv: 'pip install', re: /\bpip3?\s+install\b[^\n]*\b(?:pymupdf|pymupdf4llm)\b/i },
  { naziv: 'toml ovisnost', re: /^\s*["']?pymupdf["']?\s*(?:=|[<>~!]=?)/im },
];

export function nadiUpotrebu(sadrzaj: string): string[] {
  const tekst = sadrzaj.replace(/\r\n/g, '\n');
  return OBRASCI.filter((o) => o.re.test(tekst)).map((o) => o.naziv);
}

function pratene(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter((f) => f && EXT.test(f));
}

describe('T97: PyMuPDF (AGPL) nije u repozitoriju', () => {
  it('baseline: nijedna pracena .py/.txt/.yml/.yaml/.toml datoteka ne koristi PyMuPDF', () => {
    const datoteke = pratene();
    expect(datoteke.length).toBeGreaterThan(50);
    expect(datoteke).toContain('scripts/lib/pdf_text.py');
    const pogoci = datoteke
      .map((f) => ({ f, oblici: nadiUpotrebu(readFileSync(resolve(ROOT, f), 'utf8')) }))
      .filter((p) => p.oblici.length > 0)
      .map((p) => `${p.f}: ${p.oblici.join(', ')}`);
    expect(pogoci).toEqual([]);
  });

  it('zamjena je stvarno prisutna: pinani pdfplumber u requirements i CI-ju', () => {
    const req = readFileSync(resolve(ROOT, 'training-pipeline/requirements.txt'), 'utf8');
    expect(req).toMatch(/^pdfplumber==0\.11\.10$/m);
    expect(req).toMatch(/^pdfminer\.six==\d+$/m);
    const ci = readFileSync(resolve(ROOT, '.github/workflows/rule-claims.yml'), 'utf8');
    expect(ci).toMatch(/pip install pdfplumber==0\.11\.10 pdfminer\.six==\d+/);
  });

  describe('mutacije: gard mora pasti na svakom obliku upotrebe', () => {
    const MUTANTI: Array<[string, string]> = [
      ['import fitz', 'import fitz  # PyMuPDF\nfitz.open(p)\n'],
      ['from pymupdf import', 'from pymupdf import Rect\n'],
      ['uvlaceni import', '    try:\n        import fitz\n    except ImportError:\n        pass\n'],
      ['dinamicki uvoz', 'm = __import__("fitz")\n'],
      ['poziv pymupdf.open', 'with pymupdf.open(path) as d:\n    pass\n'],
      ['requirements pin', 'python-docx==1.2.0\npymupdf==1.28.2\n'],
      ['requirements bez pina, velika slova', 'PyMuPDF\n'],
      ['requirements donja granica', 'pymupdf>=1.26\n'],
      ['workflow pip install', '        run: pip install pdfplumber==0.11.10 pymupdf==1.28.2 olefile\n'],
      ['pyproject ovisnost', '[project]\ndependencies = [\n  "pymupdf>=1.26",\n]\n'],
      ['CRLF zavrsetci', 'import fitz\r\nfitz.open(p)\r\n'],
    ];
    for (const [naziv, sadrzaj] of MUTANTI) {
      it(`pada: ${naziv}`, () => {
        expect(nadiUpotrebu(sadrzaj).length).toBeGreaterThan(0);
      });
    }

    const CISTO: Array<[string, string]> = [
      ['pdfplumber uvoz', 'import pdfplumber\nwith pdfplumber.open(p) as d:\n    pass\n'],
      ['povijesni komentar', '# Umjesto PyMuPDF-a (AGPL-3.0) koristi se pdfplumber.\n"""PyMuPDF je zamijenjen."""\n'],
      ['requirements pdfplumber', 'pdfplumber==0.11.10\npdfminer.six==20260107\n'],
      ['pdf2docx nije pymupdf', 'pdf2docx==0.5.13\n'],
    ];
    for (const [naziv, sadrzaj] of CISTO) {
      it(`prolazi: ${naziv}`, () => {
        expect(nadiUpotrebu(sadrzaj)).toEqual([]);
      });
    }
  });
});
