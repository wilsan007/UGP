import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherDate, aujourdhui } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Info } from "../../shared/gabarits/ChargerFiche";
import { Tableau } from "../../shared/liste/Tableau";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Squelette } from "../../shared/ui/Squelette";
import { useDevises } from "../dons/donnees";
import { Conditions } from "../suivi/Conditions";
import { useDroitsTaches } from "../suivi/donnees";
import type { CompteProjet, Membre, MiseEnPlace, Projet } from "./donnees";
import { enExecution, ferme, FONCTIONS } from "./donnees";

type Saisie = { genre: "membre"; membre?: Membre } | { genre: "compte"; compte?: CompteProjet } | { genre: "liste" };

/** L'unité de gestion, son compte et ses préalables : ce que la base exige avant l'exécution. */
export function OngletMiseEnPlace({ projet }: { projet: Projet }) {
  const { t, i18n } = useTranslation();
  const { devises } = useDevises();
  const { suit } = useDroitsTaches();
  const { zone, ...saisie } = useSaisie<Saisie>();
  const base = `/projets/${projet.id}`;
  const { data, error } = useQuery({
    queryKey: ["liste", `${base}/mise-en-place`],
    queryFn: ({ signal }) => appeler<MiseEnPlace>(`${base}/mise-en-place`, { signal }),
  });
  if (error) return <Message variante="danger">{messageErreur(error, t)}</Message>;
  if (!data) return <Squelette />;

  const ecrit = suit(projet.entite_id) && !ferme(projet);
  const passe = enExecution(projet);
  const ouverte = saisie.ouverte;
  const date = (iso: string | null) => (iso ? afficherDate(iso, i18n.language) : t("mise.en_cours"));
  const oui = (fait: boolean) => t(fait ? "mise.fait" : "mise.manque");
  const champsMembre: ChampSaisie[] = [
    { nom: "nom", etiquette: t("mise.nom"), genre: "texte", obligatoire: true, maximum: 200 },
    {
      nom: "fonction",
      etiquette: t("mise.fonction"),
      genre: "choix",
      obligatoire: true,
      choix: FONCTIONS.map((valeur) => ({ valeur, libelle: t(`mise.fonction_${valeur}`) })),
    },
    { nom: "date_debut", etiquette: t("mise.depuis"), genre: "date", obligatoire: true },
    { nom: "date_fin", etiquette: t("mise.jusque"), genre: "date", aide: t("mise.jusque_aide") },
  ];
  const champsCompte = (nouveau: boolean): ChampSaisie[] => [
    { nom: "intitule", etiquette: t("mise.compte_intitule"), genre: "texte", obligatoire: true, maximum: 200 },
    { nom: "banque", etiquette: t("mise.banque"), genre: "texte", obligatoire: true, maximum: 200 },
    ...(nouveau
      ? [
          {
            nom: "devise",
            etiquette: t("don.devise"),
            genre: "choix" as const,
            obligatoire: true,
            choix: devises.map((d) => ({ valeur: d.code, libelle: `${d.code} — ${d.nom}` })),
          },
        ]
      : []),
    { nom: "numero_fin", etiquette: t("mise.numero_fin"), genre: "texte", obligatoire: true, maximum: 4, aide: t("mise.numero_aide") },
    { nom: "ouvert_le", etiquette: t("mise.ouvert_le"), genre: "date", obligatoire: true },
    ...(nouveau ? [] : [{ nom: "ferme_le", etiquette: t("mise.ferme_le"), genre: "date" as const }]),
  ];
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {passe ? (
        <p className="muted">{data.reprise_motif ? t("mise.reprise", { motif: data.reprise_motif }) : t("mise.passee")}</p>
      ) : (
        <Message variante={data.prete ? "succes" : "info"} resultat={false}>
          {t(data.prete ? "mise.prete" : "mise.pas_prete")}
        </Message>
      )}
      <dl className="detail__infos" aria-label={t("mise.controle")}>
        <Info nom={t("mise.fonction_coordonnateur")}>{oui(data.coordonnateur)}</Info>
        <Info nom={t("mise.compte")}>{oui(data.compte)}</Info>
        <Info nom={t("mise.prealables")}>
          {data.prealables === 0
            ? t("mise.aucun_prealable")
            : t("tache.bilan_sur", { faites: data.prealables - data.prealables_ouverts, total: data.prealables })}
        </Info>
      </dl>

      <h3 className="titre-section">{t("mise.equipe")}</h3>
      {ecrit && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({ genre: "membre" })}>
            {t("mise.membre_nouveau")}
          </Bouton>
        </div>
      )}
      {ouverte?.genre === "membre" && (
        <Formulaire
          key={ouverte.membre?.id ?? "membre"}
          titre={ouverte.membre ? t("mise.modifier_titre", { nom: ouverte.membre.nom }) : t("mise.membre_nouveau")}
          chemin={ouverte.membre ? `/membres/${ouverte.membre.id}` : `${base}/membres`}
          methode={ouverte.membre ? "PATCH" : "POST"}
          avecId={!ouverte.membre}
          champs={champsMembre}
          initiales={ouverte.membre ? { ...ouverte.membre, date_fin: ouverte.membre.date_fin ?? "" } : { date_debut: aujourdhui() }}
          onEnregistre={(m) => saisie.reussir(t("mise.note", { nom: (m as Membre).nom }))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<Membre>
        legende={t("mise.equipe")}
        chemin={`${base}/membres`}
        vide={t("mise.equipe_vide")}
        colonnes={[
          { cle: "nom", titre: t("mise.nom"), cellule: (m) => m.nom },
          { cle: "fonction", titre: t("mise.fonction"), cellule: (m) => t(`mise.fonction_${m.fonction}`) },
          { cle: "debut", titre: t("mise.depuis"), cellule: (m) => date(m.date_debut) },
          { cle: "fin", titre: t("mise.jusque"), cellule: (m) => date(m.date_fin) },
        ]}
        actions={
          ecrit
            ? (m) => (
                <Bouton variante="discret" aria-label={t("mise.modifier_titre", { nom: m.nom })} onClick={() => saisie.ouvrir({ genre: "membre", membre: m })}>
                  {t("commun.modifier")}
                </Bouton>
              )
            : undefined
        }
      />

      <h3 className="titre-section">{t("mise.comptes")}</h3>
      {ecrit && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({ genre: "compte" })}>
            {t("mise.compte_nouveau")}
          </Bouton>
        </div>
      )}
      {ouverte?.genre === "compte" && (
        <Formulaire
          key={ouverte.compte?.id ?? "compte"}
          titre={ouverte.compte ? t("mise.modifier_titre", { nom: ouverte.compte.intitule }) : t("mise.compte_nouveau")}
          chemin={ouverte.compte ? `/comptes-projet/${ouverte.compte.id}` : `${base}/comptes`}
          methode={ouverte.compte ? "PATCH" : "POST"}
          avecId={!ouverte.compte}
          champs={champsCompte(!ouverte.compte)}
          initiales={ouverte.compte ? { ...ouverte.compte, ferme_le: ouverte.compte.ferme_le ?? "" } : { ouvert_le: aujourdhui() }}
          onEnregistre={(c) => saisie.reussir(t("mise.note", { nom: (c as CompteProjet).intitule }))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<CompteProjet>
        legende={t("mise.comptes")}
        chemin={`${base}/comptes`}
        vide={t("mise.comptes_vide")}
        colonnes={[
          { cle: "intitule", titre: t("mise.compte_intitule"), cellule: (c) => c.intitule },
          { cle: "banque", titre: t("mise.banque"), cellule: (c) => c.banque },
          { cle: "numero", titre: t("mise.numero"), cellule: (c) => t("mise.masque", { fin: c.numero_fin }) },
          { cle: "devise", titre: t("don.devise"), cellule: (c) => c.devise },
          { cle: "ouvert", titre: t("mise.ouvert_le"), cellule: (c) => date(c.ouvert_le) },
          { cle: "ferme", titre: t("mise.ferme_le"), cellule: (c) => date(c.ferme_le) },
        ]}
        actions={
          ecrit
            ? (c) => (
                <Bouton variante="discret" aria-label={t("mise.modifier_titre", { nom: c.intitule })} onClick={() => saisie.ouvrir({ genre: "compte", compte: c })}>
                  {t("commun.modifier")}
                </Bouton>
              )
            : undefined
        }
      />

      <h3 className="titre-section">{t("mise.prealables")}</h3>
      {ecrit && !passe && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({ genre: "liste" })}>
            {t("mise.liste")}
          </Bouton>
        </div>
      )}
      {ouverte?.genre === "liste" && (
        <Formulaire
          key="liste"
          titre={t("mise.liste")}
          intro={t("mise.liste_aide")}
          chemin={`${base}/prealables`}
          champs={[
            { nom: "responsable", etiquette: t("tache.responsable"), genre: "texte", obligatoire: true, maximum: 200 },
            { nom: "echeance", etiquette: t("tache.echeance"), genre: "date", obligatoire: true },
          ]}
          initiales={{ responsable: projet.responsable }}
          onEnregistre={(r) => saisie.reussir(t("mise.liste_faite", { count: (r as { ajoutes: number }).ajoutes }))}
          onFermer={saisie.fermer}
        />
      )}
      <Conditions projet={projet.id} moments={ecrit && !passe ? ["execution"] : []} vide={t("mise.aucun_prealable")} />
    </div>
  );
}
