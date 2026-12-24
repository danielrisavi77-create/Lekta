import { describe, expect, it } from 'vitest';
import { footnoteFontSuggestionItem } from './repair-items';

const result = (over: Record<string, unknown> = {}) => ({ stats: { footnotes: 3, dominantFont: 'Times New Roman', dominantFootnoteFont: 'Calibri', ...over } });

describe('prijedlog fonta fusnota', () => {
  it('nudi se uz potvrdu i mijenja samo font', () => {
    const [item] = footnoteFontSuggestionItem(result(), { font: ['Times New Roman'] });
    expect(item).toMatchObject({ requiresConfirmation: true, params: { fontName: 'Times New Roman', deep: true } });
    expect(Object.keys(item.params)).toEqual(['fontName', 'deep']);
  });

  it('od vise dopustenih fontova bira onaj kojim je rad pisan', () => {
    expect(footnoteFontSuggestionItem(result({ dominantFont: 'Arial' }), { font: ['Times New Roman', 'Arial'] })[0].params.fontName).toBe('Arial');
  });

  it.each([
    ['fusnote su vec u dopustenom fontu', result({ dominantFootnoteFont: 'times new roman' }), { font: ['Times New Roman'] }],
    ['nema fusnota', result({ footnotes: 0 }), { font: ['Times New Roman'] }],
    ['font fusnota nije izmjeren', result({ dominantFootnoteFont: null }), { font: ['Times New Roman'] }],
    ['profil ne propisuje font', result(), {}],
    ['profil vec ima pravilo za fusnote', result(), { font: ['Times New Roman'], footnoteSize: [10] }],
  ])('ne nudi se kad %s', (_name, r, profile) => {
    expect(footnoteFontSuggestionItem(r, profile)).toEqual([]);
  });
});
