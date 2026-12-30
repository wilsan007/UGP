import { useNavigate, useSearch } from "@tanstack/react-router";

/**
 * La vue choisie dans le sélecteur d'un écran : elle vit dans l'adresse (`?vue=`), pour qu'un lien
 * puisse ouvrir l'écran avec la vue déjà choisie. Une valeur inconnue de l'écran vaut `defaut`
 * (`""` : le sélecteur reste à « Choisissez… »). Changer de vue remplace l'entrée d'historique :
 * « Précédent » quitte l'écran, il ne repasse pas par chaque vue regardée.
 */
export function useVue<T extends string>(valeurs: readonly T[], defaut: T): [T, (vue: T) => void];
export function useVue<T extends string>(valeurs: readonly T[], defaut: ""): [T | "", (vue: T | "") => void];
export function useVue<T extends string>(valeurs: readonly T[], defaut: T | ""): [T | "", (vue: T | "") => void] {
  const { vue } = useSearch({ strict: false }) as { vue?: unknown };
  const naviguer = useNavigate();
  const courante = typeof vue === "string" && (valeurs as readonly string[]).includes(vue) ? (vue as T) : defaut;
  const choisir = (choisie: T | "") =>
    void naviguer({
      search: ((precedent: Record<string, unknown>) => ({ ...precedent, vue: choisie || undefined })) as never,
      replace: true,
      // Changer d'onglet n'est pas changer de page : sans cela, le routeur remonte tout en haut.
      resetScroll: false,
    });
  return [courante, choisir];
}

/**
 * La recherche d'un changement de projet : le projet change, la vue reste. Sans cela, passer d'un
 * projet à l'autre ramènerait au sélecteur vide.
 */
export const changerDeProjet = (projet: string) => (precedent: { vue?: unknown }) => ({
  projet,
  vue: typeof precedent.vue === "string" ? precedent.vue : undefined,
});
