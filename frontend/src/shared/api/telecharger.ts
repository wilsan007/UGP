import { appelerFichier } from "./client";

/**
 * Demande un fichier au serveur et le remet au navigateur. Rejette avec le refus du serveur.
 * `nomme` : le nom déjà connu de l'écran, qui peut porter des accents (l'en-tête les code autrement).
 */
export async function telechargerFichier(chemin: string, nomme?: string): Promise<string> {
  const { nom: propose, contenu } = await appelerFichier(chemin);
  const nom = nomme ?? propose;
  const adresse = URL.createObjectURL(contenu);
  const lien = document.createElement("a");
  lien.href = adresse;
  lien.download = nom;
  lien.click();
  URL.revokeObjectURL(adresse);
  return nom;
}
