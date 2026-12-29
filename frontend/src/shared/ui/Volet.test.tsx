import { render, waitFor } from "@testing-library/react";

import { horsEcran } from "../../test/horsEcran";
import { Volet } from "./Volet";

const volet = () => document.querySelector<HTMLElement>(".volet")!;

describe("Volet", () => {
  it("amène à l'écran un détail ouvert hors de la vue et y porte le curseur", () => {
    const { amener } = horsEcran();
    render(
      <Volet>
        <section>détail</section>
      </Volet>,
    );
    expect(amener).toHaveBeenCalledOnce();
    expect(amener.mock.contexts[0]).toBe(volet());
    expect(document.activeElement).toBe(volet());
  });

  it("ne fait pas bouger l'écran quand le détail est déjà en vue", () => {
    const { amener } = horsEcran({ top: 120, bottom: 400 });
    render(
      <Volet>
        <section>détail</section>
      </Volet>,
    );
    expect(amener).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(volet());
  });

  it("replace le détail quand son contenu finit de charger", async () => {
    const { amener, placer } = horsEcran({ top: 700, bottom: 720 });
    const { rerender } = render(
      <Volet>
        <span className="chargement" />
      </Volet>,
    );
    expect(amener).not.toHaveBeenCalled();
    // Chargé, le détail dépasse le bas de l'écran.
    placer({ top: 700, bottom: 1500 });
    rerender(
      <Volet>
        <section>détail chargé</section>
      </Volet>,
    );
    await waitFor(() => expect(amener).toHaveBeenCalledOnce());
  });

  it("suit un contenu qui arrive après coup sans indicateur de chargement", async () => {
    const { amener, placer } = horsEcran({ top: 440, bottom: 600 });
    const { rerender } = render(
      <Volet>
        <section>fiche</section>
      </Volet>,
    );
    expect(amener).not.toHaveBeenCalled();
    placer({ top: 440, bottom: 1200 });
    rerender(
      <Volet>
        <section>
          fiche<table />
        </section>
      </Volet>,
    );
    await waitFor(() => expect(amener).toHaveBeenCalled());
  });

  it("au repos, ne touche ni à l'écran ni au curseur", () => {
    const { amener } = horsEcran();
    render(
      <Volet actif={false}>
        <form>saisie</form>
      </Volet>,
    );
    expect(amener).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it("revient au formulaire quand une autre ligne est reprise, sans le reconstruire", () => {
    const { amener } = horsEcran();
    const formulaire = <input aria-label="montant" />;
    const { rerender } = render(<Volet actif={false}>{formulaire}</Volet>);
    const champ = document.querySelector("input");
    rerender(<Volet cible="ligne-1">{formulaire}</Volet>);
    rerender(<Volet cible="ligne-2">{formulaire}</Volet>);
    expect(amener).toHaveBeenCalledTimes(2);
    expect(document.querySelector("input")).toBe(champ);
  });

  it("laisse le curseur au champ que le détail a lui-même choisi", () => {
    horsEcran();
    render(
      <Volet>
        <input autoFocus aria-label="champ" />
      </Volet>,
    );
    expect(document.activeElement?.getAttribute("aria-label")).toBe("champ");
  });
});
