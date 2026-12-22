// Traka napretka citanja (3 px, fiksna na vrhu); markup `.ks-progress` nosi samo naslovnica `/`.
import { createFrameCoalescer } from '../shared/frame-coalescer';
import { progressPercent, scrollRange } from './scroll-state';

export function mountReadingProgress(): void {
  const bar = document.querySelector<HTMLElement>('.ks-progress > i');
  if (!bar) return;
  let availableScroll = 0;
  const measureScrollRange = () => {
    availableScroll = scrollRange(document.documentElement.scrollHeight, window.innerHeight);
  };
  measureScrollRange();
  window.addEventListener('resize', measureScrollRange, { passive: true });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(measureScrollRange).observe(document.body);
  }
  const renderScrollState = () => {
    bar.style.width = progressPercent(window.scrollY, availableScroll) + '%';
  };
  const scheduleScroll = createFrameCoalescer<void>(renderScrollState);
  const onScroll = () => { scheduleScroll.schedule(undefined); };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}
