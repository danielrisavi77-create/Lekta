// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { mountReadingProgress } from './reading-progress';

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

it('traka prati polozaj stranice, a bez markupa ne radi nista', () => {
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => { f(); return 1; });
  expect(() => mountReadingProgress()).not.toThrow();
  document.body.innerHTML = '<div class="ks-progress"><i></i></div>';
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: window.innerHeight + 1000 });
  mountReadingProgress();
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 250 });
  window.dispatchEvent(new Event('scroll'));
  expect(document.querySelector<HTMLElement>('.ks-progress > i')!.style.width).toBe('25%');
});
