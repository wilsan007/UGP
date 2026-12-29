import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import { appliquerLangue } from "../../i18n";
import { violations } from "../../test/accessibilite";
import { ErreurApi } from "../api/client";
import { Assistant } from "./Assistant";

beforeEach(async () => {
  await appliquerLangue("fr");
});

type Executer = (cle: string) => Promise<void>;

/** Un traitement à trois étapes : l'état « faite » appartient à la page, comme s'il venait du serveur. */
function Traitement({
  executer = async () => {},
  faites = [],
  onFermer,
}: {
  executer?: Executer;
  faites?: string[];
  onFermer?: () => void;
}) {
  const [etat, definirEtat] = useState(new Set(faites));
  const etape = (cle: string, titre: string) => ({
    cle,
    titre,
    faite: etat.has(cle),
    contenu: <p>{`Contenu ${titre}`}</p>,
    action: {
      libelle: `Lancer ${titre}`,
      executer: async () => {
        await executer(cle);
        definirEtat((s) => new Set(s).add(cle));
      },
    },
  });
  return (
    <>
      <Assistant
        titre="Brouillard"
        etapes={[
          etape("tri", "Tri"),
          etape("conversion", "Conversion"),
          {
            ...etape("maj", "Mise à jour"),
            action: { ...etape("maj", "Mise à jour").action, confirmation: "Les écritures seront définitives." },
          },
        ]}
        {...(onFermer ? { onFermer } : {})}
      />
      <button type="button" onClick={() => definirEtat(new Set())}>
        {"Tout annuler"}
      </button>
    </>
  );
}

const etapes = () => within(screen.getByRole("navigation", { name: "Étapes : Brouillard" }));
const etape = (nom: RegExp) => etapes().getByRole("button", { name: nom });
const bouton = (nom: string) => screen.getByRole("button", { name: nom });
const titreEtape = () => screen.getByRole("heading", { level: 3 });

describe("l'assistant en étapes : verrouillage", () => {
  it("s'ouvre sur la première étape ; les suivantes sont verrouillées et le disent", () => {
    render(<Traitement />);
    expect(titreEtape()).toHaveTextContent("Étape 1 sur 3 : Tri");
    expect(etape(/Tri/)).toHaveAttribute("aria-current", "step");
    expect(etape(/Conversion/)).toHaveAttribute("aria-disabled", "true");
    expect(etape(/Conversion/)).toHaveTextContent("verrouillée");
    expect(etape(/Conversion/)).toHaveAccessibleDescription("Terminez d’abord : Tri");
    expect(etape(/Mise à jour/)).toHaveAccessibleDescription("Terminez d’abord : Tri");
    expect(bouton("Étape suivante")).toBeDisabled();
  });

  it("une étape verrouillée ne s'ouvre ni à la souris ni au clavier", async () => {
    render(<Traitement />);
    await userEvent.click(etape(/Conversion/));
    etape(/Mise à jour/).focus();
    await userEvent.keyboard("{Enter}");
    expect(titreEtape()).toHaveTextContent("Tri");
    expect(screen.queryByText("Contenu Conversion")).not.toBeInTheDocument();
  });

  it("reprend là où le traitement s'est arrêté", () => {
    render(<Traitement faites={["tri"]} />);
    expect(titreEtape()).toHaveTextContent("Étape 2 sur 3 : Conversion");
    expect(etape(/Tri/)).toHaveTextContent("faite");
  });

  it("une annulation en amont ramène à la première étape à faire", async () => {
    render(<Traitement faites={["tri", "conversion"]} />);
    expect(titreEtape()).toHaveTextContent("Mise à jour");
    await userEvent.click(bouton("Tout annuler"));
    expect(titreEtape()).toHaveTextContent("Tri");
    expect(etape(/Mise à jour/)).toHaveAttribute("aria-disabled", "true");
  });
});

describe("l'assistant en étapes : exécution", () => {
  it("se déroule entièrement au clavier", async () => {
    render(<Traitement />);
    bouton("Lancer Tri").focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText("Étape « Tri » terminée.")).toBeInTheDocument();
    expect(bouton("Étape suivante")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(titreEtape()).toHaveTextContent("Conversion");
    expect(titreEtape()).toHaveFocus();
    await userEvent.click(bouton("Étape précédente"));
    expect(titreEtape()).toHaveTextContent("Tri");
    expect(bouton("Lancer Tri")).toBeDisabled();
  });

  it("demande confirmation quand l'étape l'exige", async () => {
    const executer = vi.fn(async () => {});
    render(<Traitement faites={["tri", "conversion"]} executer={executer} />);
    await userEvent.click(bouton("Lancer Mise à jour"));
    const question = screen.getByRole("alertdialog", { name: "Lancer Mise à jour ?" });
    expect(question).toHaveAccessibleDescription("Les écritures seront définitives.");
    await userEvent.keyboard("{Escape}");
    expect(executer).not.toHaveBeenCalled();
    expect(bouton("Lancer Mise à jour")).toHaveFocus();
    await userEvent.click(bouton("Lancer Mise à jour"));
    await userEvent.click(bouton("Confirmer"));
    expect(executer).toHaveBeenCalledTimes(1);
  });

  it("montre le motif du refus du serveur et laisse la suite verrouillée", async () => {
    render(
      <Traitement
        executer={async () => {
          throw new ErreurApi(422, "REGLE_INVALIDE", "Le brouillard est déséquilibré");
        }}
      />,
    );
    await userEvent.click(bouton("Lancer Tri"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Le brouillard est déséquilibré");
    expect(etape(/Conversion/)).toHaveAttribute("aria-disabled", "true");
    expect(bouton("Lancer Tri")).toBeEnabled();
  });

  it("pendant l'exécution : ni second lancement, ni changement d'étape, ni fermeture", async () => {
    let liberer = () => {};
    const executer = vi.fn(() => new Promise<void>((fin) => (liberer = fin)));
    const onFermer = vi.fn();
    render(<Traitement executer={executer} faites={["tri"]} onFermer={onFermer} />);
    await userEvent.click(bouton("Lancer Conversion"));
    await userEvent.click(bouton("Lancer Conversion"));
    await userEvent.click(etape(/Tri/));
    await userEvent.keyboard("{Escape}");
    expect(executer).toHaveBeenCalledTimes(1);
    expect(titreEtape()).toHaveTextContent("Conversion");
    expect(bouton("Fermer")).toBeDisabled();
    expect(onFermer).not.toHaveBeenCalled();
    await act(async () => liberer());
    expect(bouton("Fermer")).toBeEnabled();
  });

  it("Échap ferme l'assistant au repos", async () => {
    const onFermer = vi.fn();
    render(<Traitement onFermer={onFermer} />);
    bouton("Lancer Tri").focus();
    await userEvent.keyboard("{Escape}");
    expect(onFermer).toHaveBeenCalledTimes(1);
  });

  it("n'a aucune violation d'accessibilité", async () => {
    const { container } = render(<Traitement faites={["tri"]} />);
    expect(await violations(container)).toEqual([]);
  });
});
