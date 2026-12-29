import { onTestFinished, vi } from "vitest";

type Position = { top: number; bottom: number };

/**
 * jsdom ne calcule pas la mise en page : on y déclare la position des éléments (sous l'écran par
 * défaut) et l'on observe les demandes de défilement.
 */
export function horsEcran(position: Position = { top: 2000, bottom: 2600 }) {
  const amener = vi.fn();
  const avant = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: amener });
  const cadre = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(position as DOMRect);
  onTestFinished(() => {
    cadre.mockRestore();
    if (avant) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", avant);
    else delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
  return { amener, placer: (suivante: Position) => void cadre.mockReturnValue(suivante as DOMRect) };
}
