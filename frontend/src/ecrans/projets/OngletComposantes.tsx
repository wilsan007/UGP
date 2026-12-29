import { useTranslation } from "react-i18next";

import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { estNul, pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Montant } from "../../shared/ui/Montant";
import { useDevises } from "../dons/donnees";
import type { Composante, Financement, Projet } from "./donnees";
import { cheminComposantes, ferme, useDroitsProjets } from "./donnees";
import { usePourcent } from "./Etats";

/** Le découpage de la convention : ce que chaque composante a de programmé, de réalisé et de payé. */
export function OngletComposantes({ projet }: { projet: Projet }) {
  const { t, i18n } = useTranslation();
  const { ecrit } = useDroitsProjets();
  const { decimales } = useDevises();
  const { pourcent } = usePourcent();
  const { zone, ...saisie } = useSaisie<{ composante?: Composante }>();
  const composante = saisie.ouverte?.composante;
  const ajoutable = ecrit && !ferme(projet);
  const chemin = cheminComposantes(projet);
  const montant = (c: Composante, valeur: string) => <Montant valeur={valeur} decimales={decimales(c.devise)} devise={c.devise} />;
  const taux = (valeur: string | null) => (valeur === null ? t("commun.sans_objet") : pourcent(valeur));
  const intitule = { nom: "intitule", etiquette: t("composante.intitule"), genre: "texte", obligatoire: true, maximum: 300 } as const;
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      <p className="muted">{t("composante.intro")}</p>
      {projet.activites_sans_composante > 0 && (
        <Message variante="info">{t("composante.sans", { count: projet.activites_sans_composante })}</Message>
      )}
      {ajoutable && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({})}>
            {t("composante.nouvelle")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte && !composante && (
        <Formulaire
          key="nouvelle"
          titre={t("composante.nouvelle")}
          chemin={chemin}
          avecId
          champs={[
            intitule,
            {
              nom: "don_id",
              etiquette: t("financement.don"),
              genre: "combo",
              obligatoire: true,
              parcourir: true,
              aide: t("composante.don_aide"),
              source: {
                chemin: `/projets/${projet.id}/allocations`,
                option: (f: Financement) => ({ id: f.don_id, code: f.don_code, libelle: f.don_intitule }),
              },
            },
            { nom: "montant", etiquette: t("composante.montant"), genre: "montant", obligatoire: true, aide: t("financement.montant_aide") },
          ]}
          onEnregistre={(reponse) => saisie.reussir(t("composante.fait", { intitule: (reponse as Composante).intitule }))}
          onFermer={saisie.fermer}
        />
      )}
      {composante && (
        <Formulaire
          key={composante.id}
          titre={t("composante.modifier_titre", { intitule: composante.intitule })}
          chemin={`/composantes/${composante.id}`}
          methode="PATCH"
          champs={[
            intitule,
            {
              nom: "montant",
              etiquette: t("composante.montant_en", { devise: composante.devise }),
              genre: "montant",
              obligatoire: true,
              aide: t("composante.zero"),
            },
          ]}
          initiales={{ intitule: composante.intitule, montant: pourSaisie(composante.montant, i18n.language) }}
          onEnregistre={(reponse) => saisie.reussir(t("composante.modifiee", { intitule: (reponse as Composante).intitule }))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<Composante>
        legende={t("projet.onglet_composantes")}
        chemin={chemin}
        vide={ajoutable ? t("composante.vide_gestion") : t("composante.vide")}
        colonnes={[
          {
            cle: "intitule",
            titre: t("composante.intitule"),
            cellule: (c) => (
              <span>
                {c.numero}. {c.intitule} <span className="muted">({c.don_code})</span>
              </span>
            ),
          },
          {
            cle: "montant",
            titre: t("composante.montant"),
            montant: true,
            cellule: (c) => (estNul(c.montant) ? t("financement.retire") : montant(c, c.montant)),
          },
          { cle: "programme", titre: t("composante.programme"), montant: true, cellule: (c) => montant(c, c.programme) },
          { cle: "reste", titre: t("composante.a_programmer"), montant: true, cellule: (c) => montant(c, c.a_programmer) },
          {
            cle: "activites",
            titre: t("composante.activites"),
            montant: true,
            cellule: (c) => t("composante.activites_sur", { finies: c.activites_terminees, total: c.activites }),
          },
          { cle: "avancement", titre: t("projet.avancement"), montant: true, cellule: (c) => taux(c.taux_physique) },
          { cle: "depense", titre: t("projet.depense"), montant: true, cellule: (c) => taux(c.taux_financier) },
        ]}
        actions={
          ajoutable
            ? (c) => (
                <Bouton
                  variante="discret"
                  aria-label={t("composante.modifier_titre", { intitule: c.intitule })}
                  onClick={() => saisie.ouvrir({ composante: c })}
                >
                  {t("composante.modifier")}
                </Bouton>
              )
            : undefined
        }
      />
    </div>
  );
}
