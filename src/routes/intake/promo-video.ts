/**
 * Promo video ispod ulaza. HTML nosi `controls`, pa bez JS-a radi kao obican video; ovdje se
 * kontrole skriju iza jednog gumba preko postera i vrate cim gledanje krene. Video se ne skida
 * prije klika (`preload="none"` u HTML-u), poster tek blizu ekrana, a autoplay ne postoji.
 */
export function mountPromoVideo(root: ParentNode = document): void {
  const video = root.querySelector<HTMLVideoElement>('[data-promo-video]');
  const play = root.querySelector<HTMLButtonElement>('[data-promo-play]');
  if (!video || !play) return;

  // `poster` preglednik skida odmah, a okvir je ispod prvog zaslona; zato ga HTML nosi u `data-poster`.
  const setPoster = () => { if (video.dataset.poster) video.poster = video.dataset.poster; };
  if (typeof IntersectionObserver !== 'function') setPoster();
  else {
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      near.disconnect();
      setPoster();
    }, { rootMargin: '400px 0px' });
    near.observe(video);
  }

  video.controls = false;
  play.hidden = false;

  play.addEventListener('click', () => {
    play.hidden = true;
    video.controls = true;
    video.focus();
    // Odbijen play (npr. politika preglednika) ostavlja vidljive kontrole, pa korisnik moze sam.
    void video.play().catch(() => undefined);
  });
}
