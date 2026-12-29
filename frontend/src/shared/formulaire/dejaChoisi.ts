/** La valeur de départ d'une liste à recherche, quand la fiche dit déjà le nom. */
export const dejaChoisi = (id: string, libelle: string) => ({ texte: libelle, choix: { id, code: id, libelle } });
