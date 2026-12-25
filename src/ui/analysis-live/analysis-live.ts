/**
 * ANALIZA UZIVO (ALIGNMENT Z33, varijanta A): PRIKAZ. Lijeni modul; ucitava ga `progress-scan.ts`
 * dinamickim uvozom tek kad analiza pocne, pa statican graf rute `/rad/` ne nosi ni ovaj kod ni
 * njegov CSS.
 *
 * Sve odluke o tome STO se crta zive u `analysis-live-model.ts` (cist, testiran). Ovdje je samo
 * DOM: kostur se gradi jednom, a svaki okvir mijenja tekst i atribute. Pokret je iskljucivo
 * `transform`, `opacity` i `clip-path` (Z31).
 *
 * Ekran postoji SAMO dok analiza traje: rezultat preuzima odmah, bez otkrivanja, gumba
 * "Preskoči" i drzanja (vlasnik 2026-12-24, F31). `finish` samo salje obavijest koju je korisnik
 * sam zatrazio i ne vraca nista sto bi itko mogao cekati.
 */
import './analysis-live.css';
import { readingFrame, doneText, type LiveFrame } from './analysis-live-model';

export interface LiveHandle {
  start(profile: unknown): void;
  progress(pct: number): void;
  finish(result: unknown): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

function setText(node: Element | null | undefined, text: string): void {
  if (node && node.textContent !== text) node.textContent = text;
}

function profileText(profile: unknown): { name: string; source: string } {
  const p = (profile && typeof profile === 'object' ? profile : {}) as { name?: unknown; sources?: Array<{ title?: unknown }> };
  const source = Array.isArray(p.sources) ? p.sources.find((s) => typeof s?.title === 'string')?.title : '';
  return { name: typeof p.name === 'string' ? p.name : '', source: typeof source === 'string' ? source : '' };
}

/** Kostur iz predloska. Tekstovi su doslovno iz `Analysis.dc.html` (varijanta A). */
function skeleton(): HTMLElement {
  const root = el('div', 'z33');
  root.innerHTML = [
    '<section class="z33-desk">',
    '<div class="z33-col" aria-hidden="true">',
    '<div class="z33-status"><span data-z33="status"></span></div>',
    '<div class="z33-stack">',
    '<div class="z33-under z33-under--2"></div><div class="z33-under z33-under--1"></div><div class="z33-flip"></div>',
    '<div class="z33-sheet" lang="hr"><div class="z33-text">',
    Array.from({ length: 9 }, (_, i) => `<i class="z33-line${i % 4 === 0 ? ' z33-line--short' : ''}"></i>`).join(''),
    '</div><div class="z33-lamp"></div></div>',
    '</div></div>',
    '<div class="z33-aside">',
    '<div class="z33-profile"><span class="z33-label">MJERI PREMA</span><span class="z33-profile-name" data-z33="profile"></span><span class="z33-faint" data-z33="source"></span></div>',
    '<ol class="z33-rows" data-z33="rows" aria-hidden="true"></ol>',
    '<div class="z33-notify"><span data-z33="remaining" aria-hidden="true"></span><button type="button" class="z33-link" data-z33="notify" hidden>Javi mi kad bude gotovo</button></div>',
    '</div>',
    '</section>',
  ].join('');
  return root;
}

export function mountAnalysisLive(view: HTMLElement): LiveHandle {
  const root = skeleton();
  const q = (name: string): HTMLElement => root.querySelector(`[data-z33="${name}"]`) as HTMLElement;
  // Ekran provjere je `role=status` s `aria-live`; retci bi se citali na svakom pomaku. Recenicu
  // faze nosi `#progressMessage`. Live se gasi PRIJE umetanja kostura, da ni kostur ne bude
  // procitan kao promjena (Z33-06).
  view.setAttribute('aria-live', 'off');
  view.querySelector('#progressMessage')?.setAttribute('aria-live', 'polite');
  const sidro = view.querySelector('.pv-local');
  if (sidro) sidro.before(root); else view.append(root);
  view.dataset.z33 = '';

  const notifyBtn = q('notify') as HTMLButtonElement;
  const canNotify = typeof window.Notification === 'function';
  notifyBtn.hidden = !canNotify;
  let notify = false;
  notifyBtn.addEventListener('click', async () => {
    // Dopustenje se trazi TEK na klik, nikad pri ucitavanju.
    let perm = Notification.permission;
    if (!notify && perm === 'default') {
      try { perm = await Notification.requestPermission(); } catch { perm = 'denied'; }
    }
    notify = !notify && perm === 'granted';
    setText(notifyBtn, notify ? 'Javit ću ti kad bude gotovo ✓' : 'Javi mi kad bude gotovo');
    notifyBtn.dataset.on = notify ? 'true' : 'false';
  });

  function rowsDom(frame: LiveFrame): void {
    const list = q('rows');
    if (list.children.length !== frame.rows.length) {
      list.replaceChildren(...frame.rows.map(() => {
        const li = el('li', 'z33-row');
        li.append(el('span', 'z33-icon'), el('span', 'z33-row-label'));
        return li;
      }));
    }
    frame.rows.forEach((r, i) => {
      const li = list.children[i] as HTMLElement;
      li.dataset.state = r.state;
      setText(li.children[0], r.icon);
      setText(li.children[1], r.label);
    });
  }

  function apply(pct: number): void {
    const frame = readingFrame(pct);
    setText(q('status'), frame.statusLine);
    setText(q('remaining'), view.querySelector('#progressMessage')?.textContent ?? '');
    rowsDom(frame);
  }

  return {
    start(profile) {
      notifyBtn.hidden = !canNotify;
      const p = profileText(profile);
      setText(q('profile'), p.name);
      setText(q('source'), p.source);
      apply(0);
    },
    progress: apply,
    finish(result) {
      // Gotova provjera ne obecaje buducu obavijest.
      notifyBtn.hidden = true;
      if (!notify || !canNotify || Notification.permission !== 'granted') return;
      try { new Notification('Lekta', { body: doneText(result) }); } catch { /* obavijest je usluga, ne uvjet */ }
    },
  };
}
