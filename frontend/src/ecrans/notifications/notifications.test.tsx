import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { monter, nettoyer } from "../../test/monter";
import { boite, NOTIFICATIONS } from "../../test/notifications";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";

afterEach(nettoyer);

const ouvrir = (chemin: string, listes: FauxServeur["listes"], creations: FauxServeur["creations"] = {}) =>
  monter(chemin, { comptes: [unCompte("amina")], connecteComme: "amina", listes, creations });

it("l'en-tête dit combien sont non lues et mène à la liste", async () => {
  const m = await ouvrir("/tableau-de-bord", { "/notifications": () => ({ corps: boite() }) });
  await userEvent.click(await screen.findByRole("link", { name: "Notifications, 1 non lue" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Notifications" })).toBeInTheDocument();
  const lignes = await screen.findAllByTestId("notification");
  expect(lignes).toHaveLength(2);
  expect(within(lignes[0]!).getByText("Nouvelle")).toBeInTheDocument();
  expect(within(lignes[1]!).queryByText("Nouvelle")).not.toBeInTheDocument();
  expect(await violations(m.rendu.container)).toEqual([]);
});

it("marquer comme lue relit la liste et le compteur", async () => {
  let lignes = NOTIFICATIONS;
  const m = await ouvrir(
    "/notifications",
    { "/notifications": () => ({ corps: boite(lignes) }) },
    {
      "/notifications/n1/lue": () => {
        lignes = lignes.map((n) => ({ ...n, lu_le: "2026-12-29T10:00:00Z" }));
        return { corps: {} };
      },
    },
  );
  await userEvent.click(await screen.findByRole("button", { name: /^Marquer comme lue/ }));
  await waitFor(() => expect(screen.queryByText("Nouvelle")).not.toBeInTheDocument());
  expect(screen.getByRole("link", { name: "Notifications" })).toBeInTheDocument();
  expect(m.serveur.appels.filter((a) => a.methode === "POST")).toHaveLength(1);
});

it("ouvrir mène à la page et marque, sans suivre une adresse extérieure", async () => {
  const piege = [{ ...NOTIFICATIONS[0]!, lien: "https://ailleurs.example/" }];
  const m = await ouvrir("/notifications", { "/notifications": () => ({ corps: boite(piege) }) }, { "/notifications/n1/lue": () => ({ corps: {} }) });
  await userEvent.click(await screen.findByRole("button", { name: /^Ouvrir/ }));
  await waitFor(() => expect(m.routeur.state.location.pathname).not.toBe("/notifications"));
  expect(m.routeur.state.location.href.startsWith("/")).toBe(true);
  expect(m.serveur.appels.some((a) => a.methode === "POST" && a.url.endsWith("/n1/lue"))).toBe(true);
});

it("sans notification, le dit", async () => {
  await ouvrir("/notifications", {});
  expect(await screen.findByText(/Aucune notification/)).toBeInTheDocument();
});
