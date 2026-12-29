/** L'accord du bailleur avant la signature de la centrale et le paiement ; le paiement direct (plan, §7.2 et §7.7). */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { BROUILLON, controles, EN_SIGNATURE, listesDemandes, SIGNEE } from "../../test/decaissements";
import { DON, listesDons, VERSEMENTS } from "../../test/dons";
import { monter, nettoyer } from "../../test/monter";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import { TABLEAU, VIDE } from "../../test/tableau";
import type { Avis, FicheDemande } from "./donnees";

afterEach(() => {
  vi.restoreAllMocks();
  nettoyer();
});

const COMPTES = {
  gestion: unCompte("gestion", { role: "gestionnaire", centrale: true }),
  responsable: unCompte("responsable", { role: "responsable_entite" }),
  focal: unCompte("focal", { role: "point_focal" }),
};
type Reponses = Partial<Pick<FauxServeur, "listes" | "creations" | "modifications">>;
const aller = (chemin: string, qui: keyof typeof COMPTES, { listes, ...autres }: Reponses) =>
  monter(chemin, { comptes: Object.values(COMPTES), connecteComme: qui, listes: { ...listes }, ...autres });
const ouvrir = async (demande: FicheDemande, qui: keyof typeof COMPTES = "gestion", { listes, ...autres }: Reponses = {}) => {
  const m = await aller(`/decaissements/${demande.id}`, qui, { listes: { ...listesDemandes(demande), ...listes }, ...autres });
  await screen.findByRole("heading", { level: 1, name: demande.numero });
  return m;
};
const net = (texte: string | null | undefined) => (texte ?? "").replace(/\s/g, " ");
const accord = () => screen.getByRole("region", { name: /^Accord du bailleur/ });
const bouton = (name: string | RegExp) => screen.getByRole("button", { name });
const absent = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");

const AVIS: Avis = { id: "avis-1", statut: "demande", demande_le: "2026-03-04", repondu_le: null, reference: "", motif: "", document_id: null, document_nom: null };
const EXIGEE: FicheDemande = { ...EN_SIGNATURE, accord: "a_demander", a_signer: true };
const DEMANDEE: FicheDemande = { ...EXIGEE, accord: "demande", avis: [AVIS] };

it("la centrale demande l'accord ; elle ne peut pas approuver avant, seulement rejeter", async () => {
  let demande = EXIGEE;
  const m = await ouvrir(EXIGEE, "gestion", {
    listes: { [`/decaissements/${EXIGEE.id}`]: () => ({ corps: demande }) },
    creations: {
      [`/decaissements/${EXIGEE.id}/avis`]: () => {
        demande = DEMANDEE;
        return { statut: 201, corps: demande };
      },
    },
  });
  expect(screen.getByText(/Vous pourrez approuver quand le bailleur/)).toBeInTheDocument();
  absent("Approuver et signer");
  expect(screen.queryByText("C'est à vous de signer cette demande.")).not.toBeInTheDocument();
  expect(bouton("Rejeter")).toBeInTheDocument();
  expect(await violations(m.rendu.container)).toEqual([]);
  await userEvent.click(bouton("Demander l'accord du bailleur"));
  await userEvent.click(bouton("Enregistrer"));
  await screen.findByText("Demande d'accord enregistrée.");
  expect(ecrits(m)[0]?.corps).toMatchObject({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string, demande_le: expect.any(String) as string });
  expect(await within(accord()).findByText(/Demandé le 04\/03\/2026. Pas encore de réponse/)).toBeInTheDocument();
  expect(bouton("Enregistrer l'accord")).toBeInTheDocument();
});

it("la réponse part avec sa lettre, sa date et sa référence, en un seul envoi", async () => {
  let demande = DEMANDEE;
  const m = await ouvrir(DEMANDEE, "gestion", {
    listes: { [`/decaissements/${DEMANDEE.id}`]: () => ({ corps: demande }) },
    creations: {
      "/documents": () => {
        demande = { ...DEMANDEE, accord: "obtenu", avis: [{ ...AVIS, statut: "obtenu", repondu_le: "2026-03-09", reference: "ANO-7", document_id: "p-9", document_nom: "ano.pdf" }] };
        return { statut: 201, corps: {} };
      },
    },
  });
  await userEvent.click(bouton("Enregistrer l'accord"));
  expect(screen.queryByLabelText("Type de document")).not.toBeInTheDocument(); // un seul type possible
  expect(screen.queryByLabelText("Motif du refus")).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Référence de la réponse"), "ANO-7");
  await userEvent.click(bouton("Joindre"));
  expect(ecrits(m)).toHaveLength(0); // pas d'accord sans la lettre
  await userEvent.upload(screen.getByLabelText("Fichier"), new File(["%PDF-1.4"], "ano.pdf", { type: "application/pdf" }));
  await userEvent.click(bouton("Joindre"));
  await screen.findByText("Accord du bailleur enregistré.");
  expect(ecrits(m)).toHaveLength(1);
  expect(ecrits(m)[0]?.corps).toMatchObject({ type: "non_objection", avis_id: "avis-1", reponse: "obtenu", reference: "ANO-7", repondu_le: expect.any(String) as string });
  expect(within(accord()).getByText(/Accordé le 09\/03\/2026. Référence ANO-7/)).toBeInTheDocument();
  expect(bouton("Télécharger ano.pdf")).toBeInTheDocument();
  expect(screen.queryByText(/Vous pourrez approuver quand le bailleur/)).not.toBeInTheDocument();
});

it("un refus exige son motif", async () => {
  await ouvrir(DEMANDEE);
  await userEvent.click(bouton("Enregistrer un refus"));
  await userEvent.click(bouton("Joindre"));
  expect(screen.getByLabelText("Motif du refus")).toHaveFocus();
  expect(screen.getByLabelText("Motif du refus")).toHaveAccessibleDescription("Ce champ est obligatoire.");
});

it("après un refus, l'accord se redemande", async () => {
  await ouvrir({ ...EXIGEE, accord: "refuse", avis: [{ ...AVIS, statut: "refuse", repondu_le: "2026-03-09", motif: "Trop cher" }] });
  expect(net(within(accord()).getByText(/Refusé le/).textContent)).toContain("Trop cher");
  expect(bouton("Redemander l'accord du bailleur")).toBeInTheDocument();
});

it("le ministère suit l'accord sans pouvoir y toucher, et signe avant lui", async () => {
  const premiere = EN_SIGNATURE.etapes.map((e) => ({ ...e, signee: false }));
  await ouvrir({ ...EXIGEE, etapes: premiere, signatures: [] }, "responsable");
  expect(accord()).toBeInTheDocument();
  absent(/accord du bailleur/);
  expect(screen.queryByText(/Vous pourrez approuver quand le bailleur/)).not.toBeInTheDocument();
});

it("une demande signée sans l'accord exigé ne se paie pas", async () => {
  await ouvrir({ ...SIGNEE, accord: "a_demander" });
  absent("Marquer payée");
  expect(bouton("Demander l'accord du bailleur")).toBeInTheDocument();
});

it("sans exigence, la fiche ne parle pas du bailleur", async () => {
  await ouvrir(SIGNEE);
  expect(bouton("Marquer payée")).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: /^Accord du bailleur/ })).not.toBeInTheDocument();
});

it("un paiement direct se dit sur la demande, à son contrôle et au paiement", async () => {
  await ouvrir({ ...SIGNEE, paiement_direct: true, controles: controles({ FONDS_RECUS: { detail: { direct: true, reste: "10.00" } } }) });
  expect(screen.getByText("Payé par").nextElementSibling).toHaveTextContent("Le bailleur, directement");
  expect(screen.getByText(/Le bailleur paiera lui-même : ce qu'il doit encore verser suffit/)).toBeInTheDocument();
  await userEvent.click(bouton("Marquer payée"));
  expect(screen.getByText(/La réception des fonds s'enregistre en même temps/)).toBeInTheDocument();
});

it("le ministère coche le paiement direct sur son brouillon", async () => {
  const sansPiece = { ...BROUILLON, documents: [] }; // sans pièce, la fiche s'ouvre à l'étape du paiement
  const m = await ouvrir(sansPiece, "focal", { modifications: { [`/decaissements/${BROUILLON.id}`]: () => ({ corps: BROUILLON }) } });
  await userEvent.click(bouton("Modifier"));
  await userEvent.click(screen.getByRole("checkbox", { name: /paiement direct/ }));
  await userEvent.click(bouton("Enregistrer"));
  await screen.findByText("Demande modifiée.");
  expect(ecrits(m)[0]?.corps).toMatchObject({ paiement_direct: true });
});

it("la règle se fixe sur la fiche du don, même signé", async () => {
  const m = await aller(`/dons/${DON.id}`, "gestion", { listes: listesDons(), modifications: { [`/dons/${DON.id}`]: () => ({ corps: DON }) } });
  await screen.findByRole("heading", { level: 1, name: DON.intitule });
  expect(screen.getByText("Accord du bailleur avant paiement").nextElementSibling).toHaveTextContent("Jamais exigé");
  await userEvent.click(bouton("Régler l'accord du bailleur"));
  await userEvent.selectOptions(screen.getByLabelText("Accord du bailleur avant paiement"), "À partir d'un montant");
  await userEvent.type(screen.getByLabelText("Montant en USD"), "250,50");
  await userEvent.click(bouton("Enregistrer"));
  await screen.findByText("Règle enregistrée.");
  expect(ecrits(m)[0]?.corps).toEqual({ accord_bailleur: "seuil", accord_seuil: "250.50" });
});

it("le disponible d'un don ne baisse pas pour un paiement direct ; sa ligne ne se corrige pas", async () => {
  const don = { ...DON, engage: "150.00", engage_direct: "100.00", accord_bailleur: "seuil" as const, accord_seuil: "250.50" };
  const directe = { ...VERSEMENTS[0]!, id: "v9", numero: 9, decaissement_id: "d-9" };
  await aller(`/dons/${DON.id}?vue=versements`, "gestion", { listes: listesDons(don, { [`/dons/${DON.id}/versements`]: () => ({ corps: [directe] }) }) });
  await screen.findByText("Paiement direct");
  expect(net(screen.getByText("Disponible").nextElementSibling?.textContent)).toBe("499,50USD"); // 600 - 50 - 50,50
  expect(net(screen.getByText("Accord du bailleur avant paiement").nextElementSibling?.textContent)).toBe("Exigé à partir de 250,50 USD");
  absent(/^Corriger/);
});

it("le tableau de bord dit quels accords demander et lesquels attendent", async () => {
  const ligne = TABLEAU.a_faire.signatures[0]!;
  const tableau = { ...VIDE, a_faire: { ...VIDE.a_faire, avis_a_demander: [ligne], avis_en_attente: [{ ...ligne, id: "dec-2", numero: "D-2026-00002", jours: 20 }] } };
  await aller("/", "gestion", { listes: { "/tableau-de-bord": () => ({ corps: tableau }) } });
  expect(await screen.findByRole("heading", { name: "Accords à demander au bailleur (1)" })).toBeInTheDocument();
  const attente = screen.getByRole("heading", { name: "Réponses attendues du bailleur (1)" }).parentElement!;
  expect(net(attente.textContent)).toContain("20 jours");
});
