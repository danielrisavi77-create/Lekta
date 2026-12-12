/**
 * Koliko odlomaka smije obuhvatiti PRVA sekcija da bi se jos smatrala naslovnicom.
 *
 * Provjera margina prolazi kroz SVAKU zivu sekciju i oduzima 1,5 boda po odstupajucoj strani.
 * Naslovnica s vlastitim `w:sectPr` i drugacijim marginama time je obarala cijelu provjeru sa 6/6
 * na 0/6, jer odstupaju sve cetiri strane odjednom (izmjereno, vidi
 * `tests/margins-title-page-section.test.ts`). To nije rubni slucaj: `grf-doktorski`,
 * `fhs-doktorski` i `agr-doktorski` u istoj recenici iz koje je pravilo preuzeto izricito kazu
 * "Naslovnica ima drugacije margine", pa je rad koji tocno slijedi svoju uputu gubio svih 6 bodova.
 * Ucinak nije bio vezan uz profil: pada i `efzg-specijalisticki`, koji o naslovnici ne govori nista.
 *
 * Odstupanje prve sekcije zato je UPOZORENJE (jedna odbitnica), ne pad. Prag postoji da se pod
 * "naslovnicu" ne bi moglo sakriti pola rada: sekcija dulja od ovoga boduje se normalno.
 */
export const TITLE_PAGE_MAX_PARAGRAPHS = 5;
