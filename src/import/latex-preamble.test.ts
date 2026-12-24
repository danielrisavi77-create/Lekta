import { describe, expect, it } from 'vitest';
import { latexPreamble } from './latex-preamble';

describe('preambula prema pravilima fakulteta', () => {
  it('prenosi velicinu, papir, margine, prored i font', () => {
    expect(latexPreamble({ size: [12], requireA4: true, margins: { top: 2.5, right: 2, bottom: 2.5, left: 3 }, spacing: 1.5, font: ['Times New Roman'] })).toEqual([
      '\\documentclass[12pt,a4paper]{report} % zadrži svoju klasu, promijeni samo opcije',
      '\\usepackage[top=2.5cm,bottom=2.5cm,left=3cm,right=2cm]{geometry}',
      '\\usepackage{setspace}\\setstretch{1.43} % odgovara proredu 1,5 u Wordu',
      '\\usepackage{mathptmx} % Times New Roman',
    ]);
  });

  it('ne dodaje nista sto profil ne propisuje ili ne provjerava', () => {
    expect(latexPreamble(null)).toEqual([]);
    expect(latexPreamble({})).toEqual([]);
    expect(latexPreamble({ size: [12], checkSize: false, margins: { top: 2 }, checkMargins: false, spacing: 1.5, checkSpacing: false, font: ['Arial'], checkFont: false })).toEqual([]);
    expect(latexPreamble({ font: ['Garamond'], size: [14] })).toEqual([]);
  });
});
