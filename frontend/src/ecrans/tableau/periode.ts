import { useNavigate, useSearch } from "@tanstack/react-router";

/** Par défaut, les cinq dernières années civiles, celle-ci comprise. */
export const ANNEES_PAR_DEFAUT = 5;

/** L'année de départ choisie, gardée dans l'adresse (`?depuis=`) ; `null` : tout l'historique. */
export function usePeriode(): [number | null, (choix: number | null) => void] {
  const { depuis } = useSearch({ strict: false }) as { depuis?: unknown };
  const naviguer = useNavigate();
  const annee = new Date().getFullYear();
  const defaut = annee - ANNEES_PAR_DEFAUT + 1;
  const lu = Number(depuis);
  const courante = depuis === "tout" ? null : Number.isInteger(lu) && lu >= 1900 && lu <= annee ? lu : defaut;
  const choisir = (choix: number | null) =>
    void naviguer({
      search: ((precedent: Record<string, unknown>) => ({
        ...precedent,
        depuis: choix === null ? "tout" : choix === defaut ? undefined : choix,
      })) as never,
      replace: true,
      resetScroll: false,
    });
  return [courante, choisir];
}
