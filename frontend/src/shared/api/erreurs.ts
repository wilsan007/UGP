import type { TFunction } from "i18next";

import { ErreurApi } from "./client";

/**
 * Le texte à montrer pour une erreur `{code, message}`. Les pannes que l'interface connaît sont
 * traduites ici ; un refus métier (4xx) porte déjà le motif exact du catalogue, dans la langue de
 * l'utilisateur : il est rendu tel quel. Le reste (panne du serveur, exception) ne montre rien de
 * technique.
 */
export function messageErreur(erreur: unknown, t: TFunction): string {
  if (erreur instanceof ErreurApi) {
    const connu = t(`erreur.${erreur.code}`, { defaultValue: "" });
    if (connu) return connu;
    if (erreur.statut >= 400 && erreur.statut < 500) return erreur.message;
  }
  return t("erreur.inconnue");
}
