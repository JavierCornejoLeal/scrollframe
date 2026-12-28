const PROPERTY = "overscroll-behavior-y";

/** Sequences blocking the bounce right now; the page's own value is kept while there is any. */
let active = 0;
let own: [value: string, priority: string];

/**
 * Stops the page from bouncing past its top and bottom. Returns a function, to call once, that
 * gives back the inline value the page had when no other sequence still blocks it.
 */
export function blockOverscroll(): () => void {
  const { style } = document.documentElement;
  if (!active++) {
    own = [style.getPropertyValue(PROPERTY), style.getPropertyPriority(PROPERTY)];
    style.setProperty(PROPERTY, "none");
  }
  return () => {
    if (!--active) style.setProperty(PROPERTY, ...own);
  };
}
