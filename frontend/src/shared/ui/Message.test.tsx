import { render, screen } from "@testing-library/react";

import { horsEcran } from "../../test/horsEcran";
import { Message } from "./Message";

const auDessus = { top: -500, bottom: -440 };

describe("un message hors de l'écran", () => {
  it("y est amené quand c'est un refus ou une confirmation", () => {
    const { amener } = horsEcran(auDessus);
    render(
      <>
        <Message variante="danger">Refusé</Message>
        <Message variante="succes">Enregistré</Message>
      </>,
    );
    expect(amener.mock.contexts).toEqual([screen.getByRole("alert"), screen.getByRole("status")]);
  });

  it("ne déplace pas la page quand il se voit déjà", () => {
    const { amener } = horsEcran({ top: 100, bottom: 160 });
    render(<Message variante="danger">Refusé</Message>);
    expect(amener).not.toHaveBeenCalled();
  });

  it("ne déplace pas la page pour une information, une mise en garde ou un constat affiché avec l'écran", () => {
    const { amener } = horsEcran(auDessus);
    render(
      <>
        <Message variante="info">Note</Message>
        <Message variante="attention">Prudence</Message>
        <Message variante="danger" resultat={false}>
          Pièce manquante
        </Message>
      </>,
    );
    expect(amener).not.toHaveBeenCalled();
  });

  it("amène aussi une mise en garde ou une information qui rend compte d'un geste", () => {
    const { amener } = horsEcran(auDessus);
    render(
      <Message variante="attention" resultat>
        Taux à saisir
      </Message>,
    );
    expect(amener).toHaveBeenCalledTimes(1);
  });

  it("ne ramène pas la page à chaque redessin, mais revient quand le refus change", () => {
    const { amener } = horsEcran(auDessus);
    const refus = (texte: string) => (
      <Message variante="danger">
        Code <b>{texte}</b>
      </Message>
    );
    const { rerender } = render(refus("déjà pris"));
    rerender(refus("déjà pris"));
    expect(amener).toHaveBeenCalledTimes(1);
    rerender(refus("trop long"));
    expect(amener).toHaveBeenCalledTimes(2);
  });
});
