import { QueryObserver } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react";

import { monter, nettoyer } from "../test/monter";
import { unCompte } from "../test/serveur";
import { appeler } from "../shared/api/client";

afterEach(nettoyer);

describe("la fraîcheur des écrans", () => {
  it("après une écriture, les données des autres modules sont relues ; après une lecture, non", async () => {
    const m = await monter("/", {
      comptes: [unCompte("amina")],
      connecteComme: "amina",
      listes: { "/projets/": () => ({ corps: { lignes: [] } }) },
      creations: { "/projets/p/engagements/": () => ({ statut: 201, corps: {} }) },
    });
    m.queryClient.setQueryData(["budget", "p", "situation"], { disponible: "1" });
    const perime = () => m.queryClient.getQueryState(["budget", "p", "situation"])?.isInvalidated;

    await appeler("/projets/");
    expect(perime()).toBe(false);

    await appeler("/projets/p/engagements/", { methode: "POST", corps: {} });
    expect(perime()).toBe(true);
  });

  it("une liste affichée à côté de celle qu'on écrit est relue aussitôt", async () => {
    const m = await monter("/", {
      comptes: [unCompte("amina")],
      connecteComme: "amina",
      creations: { "/projets/p/chequiers/": () => ({ statut: 201, corps: {} }) },
    });
    let lectures = 0;
    const voisine = new QueryObserver(m.queryClient, { queryKey: ["liste", "/projets/p/cheques/"], queryFn: () => ++lectures });
    const fin = voisine.subscribe(() => {});
    await waitFor(() => expect(lectures).toBe(1));

    await appeler("/projets/p/chequiers/", { methode: "POST", corps: {} });
    await waitFor(() => expect(lectures).toBe(2));
    fin();
  });
});
