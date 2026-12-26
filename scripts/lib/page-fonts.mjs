// List s webfontovima za generirane stranice koje ne ucitavaju Vite bundle. Pise ga generate-legal-pages.mjs,
// a verify-deploy-dist.mjs provjerava da postoji i da ga stranice povezuju.
export const FONTOVI_LIST = 'stranice-fontovi.css';
export const FONTOVI_LINK = `<link rel="stylesheet" href="/${FONTOVI_LIST}">`;
