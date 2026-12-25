// Ambient tipovi za module bez ugradjenih deklaracija koje monolit koristi.
// canvas-confetti (dependencies-05, BL-P3-13): paket ne nosi vlastite tipove ni @types, pa je
// prije bio `any`. Minimalna deklaracija tipizira poziv (hvata tipfelere u opcijama, npr. na
// app.ts confetti pozivu) bez dodavanja devDependencyja.
declare module 'canvas-confetti' {
  interface ConfettiOptions {
    particleCount?: number;
    angle?: number;
    spread?: number;
    startVelocity?: number;
    decay?: number;
    gravity?: number;
    drift?: number;
    flat?: boolean;
    ticks?: number;
    origin?: { x?: number; y?: number };
    colors?: string[];
    shapes?: Array<'square' | 'circle' | 'star'>;
    scalar?: number;
    zIndex?: number;
    disableForReducedMotion?: boolean;
  }
  type ConfettiFn = (options?: ConfettiOptions) => Promise<null> | null;
  const confetti: ConfettiFn & {
    reset(): void;
    // Bez platna i bez `useWorker` crta na glavnoj niti: zadani `confetti()` dize radnika iz `blob:`,
    // sto CSP (`script-src`) odbija, pa se animacija nikad ne nacrta.
    create(canvas: HTMLCanvasElement | undefined, options?: { resize?: boolean; useWorker?: boolean }): ConfettiFn;
  };
  export default confetti;
  export type { ConfettiOptions };
}

// Side-effect import paketa bez tipova (ui-boot.ts ga uvozi samo radi nuspojave: easing krivulje
// u bundle). TypeScript 7 (native compiler) je strozi i bez ove deklaracije javlja TS2882 ("Cannot
// find module or type declarations for side-effect import"); TS 5.9 ju je tiho propustao. Prazna
// deklaracija je dovoljna i forward-kompatibilna (bezopasna pod 5.9).
// Fontovi vise nisu paketi nego vendorirane datoteke (`src/assets/fonts/fonts.css`, Z7 opcija a):
// relativni `.css` import pokriva `vite/client`, pa deklaracija za njih ne treba.
declare module 'open-props/easings';

// Build-flag (vite/vitest define): dev alati (QA konzola, setup modal) postoje samo kad je true.
declare const __DEV_TOOLS__: boolean;

// Build-konstanta (samo `vite build`): verzija skupa pravila iz data/generated/profile-rules-server.json.
// Prazna u dev posluzitelju, nedefinirana u vitestu; citaj je samo iza `typeof` provjere.
declare const __LEKTA_RULES_VERSION__: string | undefined;
