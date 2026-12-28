import { clamp, progressFromRect } from "./math.js";

/** Share of the scroll a caption takes to fade in or out, at most half its range. */
const FADE = 0.04;

interface Before {
  opacity: string;
  pointerEvents?: string;
}

/** "20%" or a 0-1 number like `progress`; anything else is `fallback`. */
function edge(value: string | null, fallback: number): number {
  const [, number, percent] = /^\s*([+-]?[\d.]+)\s*(%?)\s*$/.exec(value ?? "") ?? [];
  const share = Number(number) / (percent ? 100 : 1);
  return Number.isNaN(share) ? fallback : clamp(share);
}

/** An edge at 0 or 1 is where the scroll ends, so there is nothing to fade. */
function opacityAt(progress: number, from: number, to: number, instant?: boolean): number {
  if (from >= to) return 0;
  if (instant) return progress >= from && (progress < to || to === 1) ? 1 : 0;
  const fade = Math.min(FADE, (to - from) / 2);
  const shown = Math.min(from === 0 ? 1 : (progress - from) / fade, to === 1 ? 1 : (to - progress) / fade);
  return Number(clamp(shown).toFixed(3));
}

/**
 * Hides captions that start later until `trackCaptions` runs, so they do not flash while the page loads.
 * Without scripting they stay visible. `scope` is a selector prefix, such as "scroll-sequence ".
 */
export function captionStyles(scope = ""): string {
  return `@media (scripting:enabled){${scope}[data-sf-from]:not([data-sf-from="0"],[data-sf-from="0%"]){opacity:0}}`;
}

/**
 * Shows the elements of `container` with `data-sf-from` / `data-sf-to` only in that stretch of its scroll.
 * It follows the scroll by itself: it also works where the engine does not run. Returns how to stop.
 */
export function trackCaptions(container: HTMLElement): () => void {
  /** The inline styles each caption had; `pointerEvents` only while they are overridden. */
  const tracked = new Map<HTMLElement, Before>();
  let rafId = 0;

  const paint = (caption: HTMLElement, opacity: number): void => {
    let before = tracked.get(caption);
    if (!before) {
      before = { opacity: caption.style.opacity };
      tracked.set(caption, before);
    }
    caption.style.opacity = String(opacity);
    if (!opacity) {
      before.pointerEvents ??= caption.style.pointerEvents;
      caption.style.pointerEvents = "none";
    } else if (before.pointerEvents !== undefined) {
      caption.style.pointerEvents = before.pointerEvents;
      before.pointerEvents = undefined;
    }
  };

  const restore = ({ opacity, pointerEvents }: Before, caption: HTMLElement): void => {
    caption.style.opacity = opacity;
    if (pointerEvents !== undefined) caption.style.pointerEvents = pointerEvents;
    tracked.delete(caption);
  };

  const update = (): void => {
    const captions = [...container.querySelectorAll<HTMLElement>("[data-sf-from],[data-sf-to]")];
    for (const [caption, before] of tracked) if (!captions.includes(caption)) restore(before, caption);
    if (!captions.length) return;
    const { top, height } = container.getBoundingClientRect();
    const progress = progressFromRect(top, height, window.innerHeight);
    const instant = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    for (const caption of captions) {
      const from = edge(caption.getAttribute("data-sf-from"), 0);
      const to = edge(caption.getAttribute("data-sf-to"), 1);
      // Whoever moves through the page with the keyboard has to see where they are.
      paint(caption, caption.matches(":focus-within") ? 1 : opacityAt(progress, from, to, instant));
    }
  };

  const schedule = (): void => {
    rafId ||= requestAnimationFrame(() => {
      rafId = 0;
      update();
    });
  };

  const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
  observer?.observe(container, { childList: true, subtree: true, attributeFilter: ["data-sf-from", "data-sf-to"] });
  // The section changes height when its manifest arrives: a page restored halfway down gets no scroll for that.
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
  sizes?.observe(container);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  container.addEventListener("focusin", schedule);
  container.addEventListener("focusout", schedule);
  update();

  return () => {
    observer?.disconnect();
    sizes?.disconnect();
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    container.removeEventListener("focusin", schedule);
    container.removeEventListener("focusout", schedule);
    cancelAnimationFrame(rafId);
    tracked.forEach(restore);
  };
}
