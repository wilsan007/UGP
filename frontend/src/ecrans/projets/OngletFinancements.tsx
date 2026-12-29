import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { estNul, formater, pourSaisie, soustraire } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Montant } from "../../shared/ui/Montant";
import { Pastille } from "../../shared/ui/Pastille";
import type { Don } from "../dons/donnees";
import { useDevises } from "../dons/donnees";
import { EtatDuDon } from "../dons/EtatDuDon";
import type { Financement, Projet } from "./donnees";
import { ferme, useDroitsProjets } from "./donnees";

/** La répartition des dons, vue du projet : ce que chaque don lui réserve, dans la devise du don. */
export function OngletFinancements({ projet }: { projet: Projet }) {
  const { t, i18n } = useTranslation();
  const { ecrit } = useDroitsProjets();
  const { decimales } = useDevises();
  const { zone, ...saisie } = useSaisie<{ financement?: Financement }>();
  const financement = saisie.ouverte?.financement;
  const ajoutable = ecrit && !ferme(projet);
  const chemin = `/projets/${projet.id}/allocations`;
  const montant = (f: Financement, valeur: string) => <Montant valeur={valeur} decimales={decimales(f.devise)} devise={f.devise} />;
  const exigence = { nom: "avis_ptba", etiquette: t("financement.avis_ptba"), genre: "booleen" as const };
  const option = (d: Don) => ({
    id: d.id,
    code: d.code,
    libelle: t("financement.option", {
      intitule: d.intitule,
      reste: formater(soustraire(d.montant, d.alloue), i18n.language, decimales(d.devise)),
      devise: d.devise,
    }),
  });
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {ajoutable && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({})}>
            {t("financement.nouveau")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte && !financement && (
        <Formulaire
          key="nouveau"
          titre={t("financement.nouveau")}
          chemin={chemin}
          avecId
          champs={[
            {
              nom: "don_id",
              etiquette: t("financement.don"),
              genre: "combo",
              obligatoire: true,
              parcourir: true,
              aide: t("financement.don_aide"),
              source: { chemin: "/dons?actif=1", option },
            },
            { nom: "montant_alloue", etiquette: t("financement.montant"), genre: "montant", obligatoire: true, aide: t("financement.montant_aide") },
            exigence,
          ]}
          initiales={{ avis_ptba: false }}
          onEnregistre={(reponse) => saisie.reussir(t("financement.fait", { don: (reponse as Financement).don_code }))}
          onFermer={saisie.fermer}
        />
      )}
      {financement && (
        <Formulaire
          key={financement.id}
          titre={t("financement.modifier_titre", { don: financement.don_code })}
          chemin={`/allocations/${financement.id}`}
          methode="PATCH"
          champs={[
            {
              nom: "montant_alloue",
              etiquette: t("financement.montant_en", { devise: financement.devise }),
              genre: "montant",
              obligatoire: true,
              aide: t("financement.zero"),
            },
            exigence,
          ]}
          initiales={{ montant_alloue: pourSaisie(financement.montant_alloue, i18n.language), avis_ptba: financement.avis_ptba }}
          onEnregistre={() => saisie.reussir(t("financement.modifie", { don: financement.don_code }))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<Financement>
        legende={t("projet.onglet_financements")}
        chemin={chemin}
        vide={ajoutable ? t("financement.vide_gestion") : t("financement.vide")}
        colonnes={[
          {
            cle: "don",
            titre: t("financement.don"),
            cellule: (f) => (
              <Link to="/dons/$id" params={{ id: f.don_id }} className="detail__lien detail__lien--long">
                {f.don_code} — {f.don_intitule}
              </Link>
            ),
          },
          { cle: "alloue", titre: t("don.reparti"), montant: true, cellule: (f) => montant(f, f.montant_alloue) },
          { cle: "engage", titre: t("don.engage"), montant: true, cellule: (f) => montant(f, f.engage) },
          { cle: "paye", titre: t("don.depense"), montant: true, cellule: (f) => montant(f, f.paye) },
          {
            cle: "etat",
            titre: t("financement.etat_du_don"),
            cellule: (f) => (estNul(f.montant_alloue) ? <Pastille>{t("financement.retire")}</Pastille> : <EtatDuDon etat={f.don_statut} />),
          },
        ]}
        actions={
          ecrit
            ? (f) => (
                <Bouton
                  variante="discret"
                  aria-label={t("financement.modifier_titre", { don: f.don_code })}
                  onClick={() => saisie.ouvrir({ financement: f })}
                >
                  {t("financement.modifier")}
                </Bouton>
              )
            : undefined
        }
      />
    </div>
  );
}
