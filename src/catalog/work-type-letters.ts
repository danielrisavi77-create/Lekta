/** Slovo vrste rada u `data/catalog/program-selection.json`; piše ga `scripts/gen-verified-split.mjs`. */
export const WORK_TYPE_BY_LETTER: Readonly<Record<string, string>> = {
  g: 'graduate',
  f: 'final',
  s: 'seminar',
  d: 'doctoral',
  x: 'specialist',
  p: 'project',
  a: 'article',
};
