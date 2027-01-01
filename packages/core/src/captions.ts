import { HIDDEN, SHOWN, captionLook, wordMask, type Box, type Rest, type Styles, type WordMask } from "./caption-effects.js";
import { clamp, progressFromRect } from "./math.js";

interface Caption {
  /** The inline values the page had where there are ours now. */
  own: Map<string, string>;
  effect?: string | null;
  /** Missing until it is measured, and again whenever it may have changed. */
  rest?: Rest;
}

/** "20%", or a 0-1 number like `progress`. Over 1, as in "20", the % was left out. Anything else is `fallback`. */
function edge(value: string | null, fallback: number): number {
  const [, digits, percent] = /^\s*([+-]?[\d.]+)\s*(%?)\s*$/.exec(value ?? "") ?? [];
  const number = Number(digits);
  return Number.isNaN(number) ? fallback : clamp(number / (percent || number > 1 ? 100 : 1));
}

/** Where each word is, in reading order; one split by markup ("<b>W</b>ord") is still one word. */
function measureWords(text: HTMLElement, { left, top }: DOMRect): WordMask {
  const words: Box[][] = [];
  const nodes = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let end: Box | undefined;
  while (nodes.nextNode()) {
    const node = nodes.currentNode as Text;
    for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const boxes = [...range.getClientRects()].map((rect) => ({
        left: rect.left - left,
        top: rect.top - top,
        right: rect.right - left,
        bottom: rect.bottom - top,
      }));
      const [first] = boxes;
      if (!first) continue;
      const joined =
        !index && end && (Math.abs(first.left - end.right) < 1 || Math.abs(first.right - end.left) < 1);
      if (joined) words.at(-1)!.push(...boxes);
      else words.push(boxes);
      end = boxes.at(-1);
    }
  }
  return wordMask(words);
}

function measure(container: HTMLElement, caption: HTMLElement, effect: string | null): Rest {
  let layer = caption;
  while (layer.parentElement !== container) layer = layer.parentElement!;
  const box = caption.getBoundingClientRect();
  // The layer is pinned while texts come and go, but may not be at this moment.
  const pinned = Number.parseFloat(getComputedStyle(layer).top) || 0;
  const top = pinned + (layer === caption ? 0 : box.top - layer.getBoundingClientRect().top);
  const { translate, scale, filter } = getComputedStyle(caption);
  const words = effect === "words" ? measureWords(caption, box) : undefined;
  return { top, bottom: top + box.height, translate, scale, filter, words };
}

/**
 * Hides captions that start later until `trackCaptions` runs, so they do not flash while the page loads.
 * Without scripting they stay visible. `scope` is a selector prefix, such as "scroll-sequence ".
 */
export function captionStyles(scope = ""): string {
  return `@media (scripting:enabled){${scope}[sf-from]:not([sf-from="0"],[sf-from="0%"]){opacity:0}}`;
}

/**
 * Shows the elements of `container` with `sf-from` / `sf-to` only in that stretch of its scroll, coming
 * and going as the nearest `sf-effect` says. It follows the scroll by itself: it also works where the
 * engine does not run. Returns how to stop.
 */
export function trackCaptions(container: HTMLElement): () => void {
  const tracked = new Map<HTMLElement, Caption>();
  let rafId = 0;

  /** Gives back the page's inline styles, except those in `keep`. */
  const restore = ({ own }: Caption, { style }: HTMLElement, keep: Styles = {}): void => {
    for (const [name, value] of own) {
      if (name in keep) continue;
      style.setProperty(name, value);
      own.delete(name);
    }
  };

  const paint = (caption: Caption, element: HTMLElement, look: Styles): void => {
    restore(caption, element, look);
    // All are read before any is written: in most engines -webkit-mask-* and mask-* are the same property.
    for (const name in look) if (!caption.own.has(name)) caption.own.set(name, element.style.getPropertyValue(name));
    for (const name in look) element.style.setProperty(name, String(look[name]));
  };

  const update = (): void => {
    const elements = [...container.querySelectorAll<HTMLElement>("[sf-from],[sf-to]")];
    for (const [element, caption] of tracked) {
      if (elements.includes(element)) continue;
      restore(caption, element);
      tracked.delete(element);
      sizes?.unobserve(element);
    }
    if (!elements.length) return;
    const { top, height } = container.getBoundingClientRect();
    const view = { distance: Math.max(1, height - innerHeight), width: innerWidth, height: innerHeight };
    const progress = progressFromRect(top, height, innerHeight);
    const instant = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const stale: HTMLElement[] = [];
    for (const element of elements) {
      let caption = tracked.get(element);
      if (!caption) {
        caption = { own: new Map() };
        tracked.set(element, caption);
        sizes?.observe(element);
      }
      const source = element.closest("[sf-effect]");
      const effect = container.contains(source) ? source!.getAttribute("sf-effect") : null;
      if (caption.effect !== effect) caption.rest = undefined;
      caption.effect = effect;
      if (!caption.rest && !instant) stale.push(element);
    }
    if (stale.length) {
      // Texts may be inside others: none may be moved while measuring. Opacity stays, or the page's transitions would run.
      for (const [element, caption] of tracked) restore(caption, element, HIDDEN);
      for (const element of stale) {
        const caption = tracked.get(element)!;
        caption.rest = measure(container, element, caption.effect!);
      }
      // Measuring is what makes the browser ask for the fonts.
      if (document.fonts?.status === "loading") document.fonts.ready.then(remeasure);
    }
    for (const [element, caption] of tracked) {
      const from = edge(element.getAttribute("sf-from"), 0);
      const to = edge(element.getAttribute("sf-to"), 1);
      // Whoever moves through the page with the keyboard has to see where they are.
      const look = element.matches(":focus-within")
        ? SHOWN
        : captionLook(caption.effect!, progress, from, to, view, instant ? undefined : caption.rest);
      paint(caption, element, look);
    }
  };

  const schedule = (): void => {
    rafId ||= requestAnimationFrame(() => {
      rafId = 0;
      update();
    });
  };

  const remeasure = (): void => {
    for (const caption of tracked.values()) caption.rest = undefined;
    schedule();
  };

  const observer =
    typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver((records) => {
          for (const [element, caption] of tracked)
            if (records.some(({ target }) => element.contains(target))) caption.rest = undefined;
          schedule();
        });
  observer?.observe(container, {
    childList: true,
    characterData: true,
    subtree: true,
    attributeFilter: ["sf-from", "sf-to", "sf-effect"],
  });
  // The section changes height when its manifest arrives: a page restored halfway down gets no scroll for that.
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(remeasure);
  sizes?.observe(container);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", remeasure, { passive: true });
  container.addEventListener("focusin", schedule);
  container.addEventListener("focusout", schedule);
  update();

  return () => {
    observer?.disconnect();
    sizes?.disconnect();
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", remeasure);
    container.removeEventListener("focusin", schedule);
    container.removeEventListener("focusout", schedule);
    cancelAnimationFrame(rafId);
    // Fonts may still arrive: nothing is scheduled any more.
    rafId = -1;
    for (const [element, caption] of tracked) restore(caption, element);
  };
}
