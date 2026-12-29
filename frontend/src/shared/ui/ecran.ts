/**
 * Amène un élément à l'écran quand il n'y est pas. Il est en vue quand son début est à l'écran, et
 * qu'il y tient entier ou commence dans la moitié haute : la page ne bouge alors pas.
 */
export function amener(element: HTMLElement, bloc: ScrollLogicalPosition): void {
  if (!element.isConnected) return;
  const { top, bottom } = element.getBoundingClientRect();
  const ecran = window.innerHeight;
  if (0 <= top && (bottom <= ecran || top <= ecran / 2)) return;
  const sobre = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView?.({ block: bloc, behavior: sobre ? "auto" : "smooth" });
}
