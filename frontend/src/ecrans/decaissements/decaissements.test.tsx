import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { BROUILLON, controles, EN_SIGNATURE, FACTURE, listesDemandes, SIGNEE } from "../../test/decaissements";
import { capterTelechargements } from "../../test/fichiers";
import { monter, nettoyer } from "../../test/monter";
import { PROJET } from "../../test/projets";
import { ACTIVITES, AN, PLAN } from "../../test/ptba";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import type { FicheDemande } from "./donnees";

afterEach(() => {
  vi.restoreAllMocks();
  nettoyer();
});

const COMPTES = {
  gestion: unCompte("gestion", { role: "gestionnaire", centrale: true }),
  decideur: unCompte("decideur", { role: "decideur", centrale: true }),
  responsable: unCompte("responsable", { role: "responsable_entite" }),
  focal: unCompte("focal", { role: "point_focal" }),
  lecteur: unCompte("lecteur", { role: "lecteur" }),
};
type Qui = keyof typeof COMPTES;
type Reponses = Partial<Pick<FauxServeur, "listes" | "creations" | "modifications">>;

const aller = (chemin: string, qui: Qui, demande: FicheDemande, reponses: Reponses = {}) =>
  monter(chemin, { comptes: Object.values(COMPTES), connecteComme: qui, ...reponses, listes: { ...listesDemandes(demande), ...reponses.listes } });
const ouvrir = async (demande: FicheDemande, qui: Qui = "focal", reponses: Reponses = {}) => {
  const m = await aller(`/decaissements/${demande.id}`, qui, demande, reponses);
  await screen.findByRole("heading", { level: 1, name: demande.numero });
  return m;
};
const url = (d: FicheDemande, suite = "") => `/decaissements/${d.id}${suite}`;
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");
const bouton = (name: string | RegExp) => screen.getByRole("button", { name });
const absent = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const net = (texte: string | null | undefined) => (texte ?? "").replace(/\s/g, " ");
const refuse = (code: string, message: string, statut = 422) => () => ({ statut, corps: { code, message, champ: null } });
const lignesDeControle = () => within(screen.getByRole("list", { name: "Contrôles" })).getAllByRole("listitem").map((l) => net(l.textContent));

describe("la liste", () => {
  it("nomme la demande, son montant, son état et la signature qu'on attend", async () => {
    const m = await aller("/decaissements", "gestion", EN_SIGNATURE);
    const ligne = await screen.findByTestId("ligne");
    const lu = Object.fromEntries([...ligne.querySelectorAll("td[data-label]")].map((c) => [c.getAttribute("data-label"), net(c.textContent)]));
    expect(lu).toMatchObject({
      Numéro: "D-2026-00001", Objet: "Acompte forage", Bénéficiaire: "Fournisseur fictif", Projet: "P-1",
      "Ministère ou entité": "Ministère de l'Environnement", Montant: "120,50USD", État: "En signatureAttend : Gestionnaire",
    });
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("« À signer par moi » filtre au serveur, comme son classeur Excel", async () => {
    const noms = capterTelechargements();
    const m = await aller("/decaissements", "gestion", EN_SIGNATURE, { listes: { "/exports/decaissements.xlsx": () => ({ corps: {} }) } });
    await userEvent.click(await screen.findByRole("tab", { name: "À signer par moi" }));
    await waitFor(() => expect(m.serveur.appels.at(-1)?.url).toBe("/api/decaissements?a_signer=1&page=1"));
    await userEvent.type(screen.getByRole("searchbox"), "forage");
    await waitFor(() => expect(m.serveur.appels.at(-1)?.url).toContain("q=forage"));
    await userEvent.click(await screen.findByRole("button", { name: /^Exporter Excel/ }));
    await waitFor(() => expect(noms).toHaveLength(1));
    expect(m.serveur.appels.at(-1)?.url).toBe("/api/exports/decaissements.xlsx?a_signer=1&q=forage");
  });

  it.each<[Qui, string[]]>([
    ["gestion", ["Toutes les demandes", "À signer par moi", "À payer"]],
    ["decideur", ["Toutes les demandes", "À signer par moi", "Dérogations à décider"]],
    ["responsable", ["Toutes les demandes", "À signer par moi"]],
    ["focal", []],
    ["lecteur", []],
  ])("%s ne voit que les vues de son rôle", async (qui, attendues) => {
    await aller("/decaissements", qui, EN_SIGNATURE);
    await screen.findByTestId("ligne");
    expect(screen.queryAllByRole("tab").map((o) => o.textContent)).toEqual(attendues);
    if (qui === "decideur" || qui === "lecteur") absent("Nouvelle demande");
    else expect(bouton("Nouvelle demande")).toBeInTheDocument();
  });
});

describe("la création", () => {
  it("va de l'activité au paiement, puis continue sur la fiche avec les pièces", async () => {
    const sansPiece = { ...BROUILLON, documents: [] };
    const m = await aller("/decaissements", "focal", sansPiece, { creations: { "/decaissements": () => ({ statut: 201, corps: sansPiece }) } });
    await userEvent.click(await screen.findByRole("button", { name: "Nouvelle demande" }));
    await screen.findByRole("heading", { name: "Étape 1 sur 3 : Activité" });
    expect(bouton("Étape suivante")).toBeDisabled();
    await userEvent.click(screen.getByLabelText("Projet", { selector: "input" }));
    await userEvent.click(await screen.findByRole("option", { name: /P-1/ }));
    expect(m.serveur.appels.some((a) => a.url === "/api/ptba?payables=1")).toBe(true);
    await waitFor(() => expect(screen.getByRole("option", { name: "1. Forer" })).toBeInTheDocument());
    await userEvent.selectOptions(screen.getByLabelText("Activité"), "1. Forer");
    expect(net(screen.getByText("Reste").nextElementSibling?.textContent)).toBe("650,00 USD");
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(bouton("Étape suivante"));
    await userEvent.type(screen.getByLabelText("Objet"), "Acompte forage");
    await userEvent.type(screen.getByLabelText("Bénéficiaire"), "Fournisseur fictif");
    await userEvent.type(screen.getByLabelText("Montant en USD"), "120,50");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByRole("heading", { level: 1, name: BROUILLON.numero });
    expect(ecrits(m)).toHaveLength(1);
    expect(ecrits(m)[0]?.corps).toMatchObject({ activite_id: ACTIVITES[0]!.id, objet: "Acompte forage", montant: "120.50", id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string });
    // Sans pièce, on ne passe pas aux contrôles.
    expect(screen.getByRole("heading", { name: "Étape 2 sur 3 : Paiement et pièces" })).toBeInTheDocument();
    expect(screen.getByText(/Joignez une facture, une preuve/)).toBeInTheDocument();
    expect(bouton("Étape suivante")).toBeDisabled();
  });

  it("joindre la facture ouvre les contrôles", async () => {
    let documents: FicheDemande["documents"] = [];
    const m = await ouvrir({ ...BROUILLON, documents }, "focal", {
      listes: { [url(BROUILLON)]: () => ({ corps: { ...BROUILLON, documents } }) },
      creations: {
        "/documents": () => {
          documents = [FACTURE];
          return { statut: 201, corps: FACTURE };
        },
      },
    });
    await userEvent.click(await screen.findByRole("button", { name: "Joindre un document" }));
    await userEvent.upload(screen.getByLabelText("Fichier"), new File(["%PDF-1.4"], "Facture 12.pdf", { type: "application/pdf" }));
    await userEvent.click(bouton("Joindre"));
    await waitFor(() => expect(bouton("Étape suivante")).toBeEnabled());
    expect(ecrits(m)[0]?.corps).toMatchObject({ type: "facture", projet_id: PROJET.id, decaissement_id: BROUILLON.id });
    await userEvent.click(bouton("Étape suivante"));
    expect(lignesDeControle()).toHaveLength(9);
  });
});

describe("la demande qu'on prépare", () => {
  it("reprend aux contrôles, dit chacun en toutes lettres, et s'envoie après confirmation", async () => {
    let demande: FicheDemande = BROUILLON;
    const m = await ouvrir(BROUILLON, "focal", {
      listes: { [url(BROUILLON)]: () => ({ corps: demande }) },
      creations: {
        [url(BROUILLON, "/soumission")]: () => {
          demande = { ...EN_SIGNATURE, etape: "Responsable du ministère", signatures: [] };
          return { corps: demande };
        },
      },
    });
    expect(screen.getByRole("heading", { name: "Étape 3 sur 3 : Contrôles et envoi" })).toBeInTheDocument();
    await waitFor(() => expect(lignesDeControle()[2]).toBe("Conforme. Le budget de l'activité suffit : il reste 650,00 USD pour 120,50 USD demandés."));
    expect(lignesDeControle()[4]).toContain("du 10/01/2026 au 31/12/2027");
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(bouton("Envoyer en signature"));
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.click(bouton("Confirmer"));
    const message = await screen.findByText("Demande envoyée. Elle attend : Responsable du ministère.");
    await waitFor(() => expect(document.activeElement).toContainElement(message));
    absent("Modifier");
  });

  it("un contrôle en défaut bloque l'envoi ; une dérogation accordée le débloque", async () => {
    const enDefaut = { ...BROUILLON, controles: controles({ BUDGET_ACTIVITE: { conforme: false }, PIECES: { conforme: false } }) };
    const { rendu } = await ouvrir(enDefaut);
    expect(lignesDeControle()[2]).toMatch(/^Non conforme\. Le budget de l'activité ne suffit pas/);
    expect(screen.getByText("Il reste 2 contrôles à régler avant l'envoi.")).toBeInTheDocument();
    absent("Envoyer en signature");
    absent(/Demander une dérogation : Pièces/);
    rendu.unmount();
    nettoyer();
    const accordee = { id: "g1", beneficiaire_vise: "Fournisseur fictif", objet_vise: "Acompte forage", controle: "BUDGET_ACTIVITE" as const, motif: "Urgence", montant_vise: "200.00", statut: "accordee" as const, demande_par: "u-focal", decide_le: "2026-03-02T08:00:00Z", motif_decision: "D'accord" };
    await ouvrir({ ...BROUILLON, controles: controles({ BUDGET_ACTIVITE: { conforme: false, derogation: "accordee" } }), derogations: [accordee] });
    await waitFor(() => expect(lignesDeControle()[2]).toContain("Dérogation accordée jusqu'à 200,00 USD. Motif : Urgence Décision : D'accord"));
    expect(bouton("Envoyer en signature")).toBeInTheDocument();
  });

  it("demande une dérogation avec un motif", async () => {
    const m = await ouvrir({ ...BROUILLON, controles: controles({ BUDGET_ACTIVITE: { conforme: false } }) }, "focal", {
      creations: { [url(BROUILLON, "/derogations")]: () => ({ statut: 201, corps: {} }) },
    });
    await userEvent.click(bouton("Demander une dérogation : Budget de l'activité"));
    await userEvent.click(bouton("Enregistrer"));
    expect(ecrits(m)).toHaveLength(0); // sans motif, rien ne part
    await userEvent.type(screen.getByLabelText("Motif de la dérogation"), "Urgence");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText(/^Dérogation demandée : /);
    expect(ecrits(m)[0]?.corps).toMatchObject({ controle: "BUDGET_ACTIVITE", motif: "Urgence" });
  });

  it("après une révision du PTBA, dit de reprendre l'activité dans le plan en vigueur", async () => {
    const m = await ouvrir({ ...BROUILLON, activite_id: "ancienne", controles: controles({ ACTIVITE_PTBA: { conforme: false, detail: { statut_ptba: "remplace", annee: AN } } }) }, "focal", {
      modifications: { [url(BROUILLON)]: () => ({ corps: BROUILLON }) },
    });
    expect(lignesDeControle()[1]).toBe(`Non conforme. Il faut une activité du PTBA approuvé de ${AN} ; celle-ci vient d'un PTBA remplacé de ${AN}.`);
    await userEvent.click(bouton(/^1\. Activité/));
    expect(screen.getByText(/choisissez-la dans le plan en vigueur/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Changer d'activité" }));
    await userEvent.selectOptions(screen.getByLabelText("Activité"), "1. Forer");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("Activité changée.");
    expect(ecrits(m)[0]).toMatchObject({ methode: "PATCH", corps: { activite_id: ACTIVITES[0]!.id } });
    expect(m.serveur.appels.some((a) => a.url === `/api/ptba/${PLAN.id}`)).toBe(true);
  });

  it("se corrige à l'étape 2 et s'annule après une question", async () => {
    const m = await ouvrir(BROUILLON, "focal", {
      modifications: { [url(BROUILLON)]: () => ({ corps: BROUILLON }) },
      creations: { [url(BROUILLON, "/annulation")]: () => ({ corps: { ...BROUILLON, statut: "annule" } }) },
    });
    await userEvent.click(bouton(/^2\. Paiement/));
    await userEvent.click(bouton("Modifier"));
    const montant = screen.getByLabelText("Montant en USD");
    expect(montant).toHaveValue("120,5");
    await userEvent.clear(montant);
    await userEvent.type(montant, "99,99");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("Demande modifiée.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ montant: "99.99", objet: "Acompte forage" });
    await userEvent.click(bouton("Annuler la demande"));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Annuler la demande" }));
    await screen.findByText("Demande annulée.");
    expect(ecrits(m)).toHaveLength(2);
  });

  it("un autre compte la lit sans pouvoir la changer", async () => {
    await ouvrir(BROUILLON, "lecteur");
    expect(screen.getByText("Les signatures commencent quand la demande est envoyée.")).toBeInTheDocument();
    for (const nom of ["Modifier", "Annuler la demande", "Envoyer en signature", "Joindre un document"]) absent(nom);
  });
});

describe("la dérogation, côté décideur", () => {
  const demandee = { id: "g1", beneficiaire_vise: "Fournisseur fictif", objet_vise: "Acompte forage", controle: "BUDGET_ACTIVITE" as const, motif: "Urgence", montant_vise: "120.50", statut: "demandee" as const, demande_par: "u-focal", decide_le: null, motif_decision: "" };
  const EN_ATTENTE = { ...BROUILLON, controles: controles({ BUDGET_ACTIVITE: { conforme: false, derogation: "demandee" } }), derogations: [demandee] };

  it("s'accorde ou se refuse avec un motif", async () => {
    const m = await ouvrir(EN_ATTENTE, "decideur", { creations: { "/derogations/g1/decision": () => ({ corps: {} }) } });
    expect(lignesDeControle()[2]).toContain("Motif : Urgence");
    await userEvent.click(bouton("Refuser"));
    await userEvent.type(screen.getByLabelText("Motif de la décision"), "Budget épuisé");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("Dérogation refusée.");
    expect(ecrits(m)[0]?.corps).toEqual({ statut: "refusee", motif_decision: "Budget épuisé" });
  });

  it("ne se décide ni par celui qui la demande, ni par un autre rôle", async () => {
    const { rendu } = await ouvrir({ ...EN_ATTENTE, derogations: [{ ...demandee, demande_par: "u-decideur" }] }, "decideur");
    absent("Accorder");
    rendu.unmount();
    nettoyer();
    await ouvrir(EN_ATTENTE, "gestion");
    absent("Accorder");
  });
});

describe("la signature", () => {
  const A_SIGNER = { ...EN_SIGNATURE, a_signer: true };

  it("montre la frise : fait, en attente, à venir", async () => {
    const m = await ouvrir(EN_SIGNATURE, "lecteur");
    const frise = within(screen.getByRole("region", { name: "Signatures" })).getAllByRole("listitem").map((l) => net(l.textContent));
    expect(frise[0]).toMatch(/Responsable du ministère Fait\s?Resp Test, Secrétaire générale, 03\/03\/2026/);
    expect(frise[1]).toContain("Gestionnaire En attente");
    expect(frise[2]).toContain("Décideur À venir");
    absent("Approuver et signer");
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("montre le contenu et les pièces avant les cases, jamais cochées, et envoie l'empreinte lue", async () => {
    const m = await ouvrir(A_SIGNER, "gestion", { creations: { [url(A_SIGNER, "/signature")]: () => ({ statut: 201, corps: {} }) } });
    const cases = screen.getAllByRole("checkbox");
    expect(cases).toHaveLength(2);
    for (const c of cases) expect(c).not.toBeChecked();
    for (const lu of [screen.getAllByText("Fournisseur fictif")[0]!, screen.getByText("Facture 12.pdf")])
      expect(lu.compareDocumentPosition(cases[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(cases[0]!);
    await userEvent.click(bouton("Approuver et signer"));
    expect(await screen.findByText("Pour approuver, cochez les deux cases.")).toBeInTheDocument();
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.click(cases[1]!);
    expect(screen.queryByText("Pour approuver, cochez les deux cases.")).not.toBeInTheDocument();
    await userEvent.dblClick(bouton("Approuver et signer"));
    await screen.findByText("Signature enregistrée.");
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ approuve: true, conforme_ptba: true, conforme_convention: true, motif: "", empreinte: "e".repeat(64) }]);
  });

  it("signée, elle retire les cases et porte le curseur au compte rendu", async () => {
    let demande: FicheDemande = A_SIGNER;
    await ouvrir(A_SIGNER, "gestion", {
      listes: { [url(A_SIGNER)]: () => ({ corps: demande }) },
      creations: {
        [url(A_SIGNER, "/signature")]: () => {
          demande = SIGNEE;
          return { statut: 201, corps: {} };
        },
      },
    });
    for (const c of screen.getAllByRole("checkbox")) await userEvent.click(c);
    await userEvent.click(bouton("Approuver et signer"));
    const message = await screen.findByText("Signature enregistrée.");
    await waitFor(() => expect(screen.queryAllByRole("checkbox")).toHaveLength(0));
    expect(document.activeElement).toContainElement(message);
  });

  it("un contenu modifié se dit, décoche les cases et relit la demande", async () => {
    const m = await ouvrir(A_SIGNER, "gestion", { creations: { [url(A_SIGNER, "/signature")]: refuse("CONTENU_MODIFIE", "Le contenu a changé.", 409) } });
    for (const c of screen.getAllByRole("checkbox")) await userEvent.click(c);
    const lectures = () => m.serveur.appels.filter((a) => a.methode === "GET" && a.url === `/api${url(A_SIGNER)}`).length;
    const avant = lectures();
    await userEvent.click(bouton("Approuver et signer"));
    expect(await screen.findByText("Le contenu a changé.")).toBeInTheDocument();
    for (const c of screen.getAllByRole("checkbox")) expect(c).not.toBeChecked();
    await waitFor(() => expect(lectures()).toBeGreaterThan(avant));
  });

  it("se rejette avec un motif", async () => {
    const m = await ouvrir(A_SIGNER, "gestion", { creations: { [url(A_SIGNER, "/signature")]: () => ({ statut: 201, corps: {} }) } });
    await userEvent.click(bouton("Rejeter"));
    await userEvent.type(screen.getByLabelText("Motif du rejet"), "Pièce illisible");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("Demande rejetée.");
    expect(ecrits(m)[0]?.corps).toEqual({ approuve: false, conforme_ptba: false, conforme_convention: false, empreinte: "e".repeat(64), motif: "Pièce illisible" });
  });
});

describe("le paiement et l'annulation", () => {
  it("la gestion marque payée, avec la référence", async () => {
    const m = await ouvrir(SIGNEE, "gestion", { creations: { [url(SIGNEE, "/paiement")]: () => ({ corps: {} }) } });
    await userEvent.click(bouton("Marquer payée"));
    await userEvent.type(screen.getByLabelText("Référence du paiement"), "VIR-9");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("Paiement enregistré.");
    expect(ecrits(m)[0]?.corps).toEqual({ reference_paiement: "VIR-9", paye_le: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) as string });
  });

  it("personne d'autre ne paie, pas même la gestion qui a créé la demande", async () => {
    const { rendu } = await ouvrir({ ...SIGNEE, cree_par: "u-gestion" }, "gestion");
    absent("Marquer payée");
    rendu.unmount();
    nettoyer();
    await ouvrir(SIGNEE, "decideur");
    absent("Marquer payée");
  });

  it("un paiement s'annule par le décideur seul, avec un motif", async () => {
    const payee: FicheDemande = { ...SIGNEE, statut: "paye", paye_le: "2026-03-10", reference_paiement: "VIR-9" };
    const { rendu } = await ouvrir(payee, "gestion");
    absent("Annuler le paiement");
    expect(screen.getByText("Payée, référence VIR-9")).toBeInTheDocument();
    rendu.unmount();
    nettoyer();
    const m = await ouvrir(payee, "decideur", { creations: { [url(payee, "/annulation")]: () => ({ corps: {} }) } });
    await userEvent.click(bouton("Annuler le paiement"));
    await userEvent.type(screen.getByLabelText("Motif de l'annulation"), "Fonds restitués");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("Demande annulée.");
    expect(ecrits(m)[0]?.corps).toEqual({ motif: "Fonds restitués" });
  });
});

describe("le bordereau", () => {
  it("porte contenu, contrôles, signataires, dates et empreinte, et s'imprime", async () => {
    const imprimer = vi.fn();
    vi.stubGlobal("print", imprimer);
    const m = await aller(url(SIGNEE, "/bordereau"), "gestion", SIGNEE);
    await screen.findByRole("heading", { level: 1, name: "Bordereau de décaissement D-2026-00001" });
    expect(screen.getByText("e".repeat(64))).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(4);
    expect(net(screen.getAllByRole("row")[2]!.textContent)).toMatch(/2\. Gestionnaire.*Signataire 2.*Approuvé.*03\/03\/2026/);
    expect(screen.getAllByText("Conforme.")).toHaveLength(9);
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(bouton("Imprimer"));
    expect(imprimer).toHaveBeenCalledTimes(1);
  });
});
