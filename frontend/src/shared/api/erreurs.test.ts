import { appliquerLangue, i18n } from "../../i18n";
import { ErreurApi } from "./client";
import { messageErreur } from "./erreurs";

const dire = (erreur: unknown) => messageErreur(erreur, i18n.t);

describe("messages d'erreur", () => {
  beforeAll(async () => appliquerLangue("fr"));

  it("rend tel quel le motif d'un refus métier, déjà dans la langue de l'utilisateur", () => {
    expect(dire(new ErreurApi(422, "REGLE_INVALIDE", "Impossible : utilisé par une écriture."))).toBe(
      "Impossible : utilisé par une écriture.",
    );
  });

  it.each([
    [0, "ERREUR_RESEAU", "injoignable"],
    [500, "ERREUR_SERVEUR", "Quelque chose s'est mal passé"],
    [403, "CSRF_INVALIDE", "La page a expiré"],
  ])("traduit elle-même les pannes techniques (%i %s)", (statut, code, attendu) => {
    expect(dire(new ErreurApi(statut, code, "détail technique"))).toContain(attendu);
  });

  it("ne montre jamais le message d'une panne du serveur ni d'une exception du navigateur", () => {
    expect(dire(new ErreurApi(500, "PANNE", "Traceback…"))).toBe("Une erreur inattendue est survenue.");
    expect(dire(new TypeError("x is undefined"))).toBe("Une erreur inattendue est survenue.");
  });
});
