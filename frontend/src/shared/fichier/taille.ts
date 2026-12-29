import type { TFunction } from "i18next";

/** La taille d'un fichier, dite dans la langue de l'écran : « 12 Ko », « 1,2 Mo ». */
export function tailleLisible(octets: number, langue: string, t: TFunction): string {
  const mo = octets >= 1024 * 1024;
  const nombre = new Intl.NumberFormat(langue, { maximumFractionDigits: mo ? 1 : 0 });
  return t(mo ? "depot.mo" : "depot.ko", { nombre: nombre.format(mo ? octets / 1024 / 1024 : Math.max(1, octets / 1024)) });
}
