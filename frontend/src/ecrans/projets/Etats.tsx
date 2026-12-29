import { useTranslation } from "react-i18next";

import { formater, largeurJauge, rapportDe } from "../../shared/money/montant";
import { Pastille } from "../../shared/ui/Pastille";
import type { EtatJalon, EtatProjet, MiseAJour, Projet } from "./donnees";
import { ferme } from "./donnees";

const ETATS = { actif: "succes", suspendu: "attention", clos: "neutre", annule: "neutre" } as const;
const FEUX = { vert: "succes", orange: "attention", rouge: "alerte" } as const;
const JALONS = { fait: "succes", retard: "alerte", a_venir: "neutre" } as const;

export function EtatDuProjet({ etat }: { etat: EtatProjet }) {
  const { t } = useTranslation();
  return <Pastille variante={ETATS[etat]}>{t(`projet.etat.${etat}`)}</Pastille>;
}

/** Le feu : une couleur et le mot du serveur. Un projet fermé n'a plus rien à surveiller. */
export function FeuDuProjet({ projet }: { projet: Projet }) {
  const { t } = useTranslation();
  if (ferme(projet)) return <span className="muted">{t("commun.sans_objet")}</span>;
  return <Pastille variante={FEUX[projet.feu.couleur]}>{projet.feu.mot}</Pastille>;
}

const MISES_A_JOUR = { brouillon: "neutre", soumis: "accent", valide: "succes", rejete: "alerte" } as const;
export function EtatDeLaMiseAJour({ etat }: { etat: MiseAJour["statut"] }) {
  const { t } = useTranslation();
  return <Pastille variante={MISES_A_JOUR[etat]}>{t(`maj.etat_${etat}`)}</Pastille>;
}

export function EtatDuJalon({ etat }: { etat: EtatJalon }) {
  const { t } = useTranslation();
  return <Pastille variante={JALONS[etat]}>{t(`jalon.etat_${etat}`)}</Pastille>;
}

/** « 68,3 % », ou pourquoi on ne peut pas le dire. */
export function usePourcent() {
  const { t, i18n } = useTranslation();
  return {
    pourcent: (valeur: string | null) =>
      valeur === null ? t("projet.taux_manquant") : t("projet.pourcent", { nombre: formater(valeur, i18n.language, 1) }),
    depense: (projet: Projet) =>
      projet.taux_financier !== null
        ? t("projet.pourcent", { nombre: formater(projet.taux_financier, i18n.language, 1) })
        : projet.taux_manquant
          ? t("projet.taux_manquant")
          : t("projet.sans_financement"),
  };
}

/** Une barre : le repère visuel d'un pourcentage toujours écrit à côté. */
export function Barre({ nom, texte, valeur, detail }: { nom: string; texte: string; valeur: string | null; detail?: string }) {
  return (
    <div className="projet__barre">
      <dt>{nom}</dt>
      <dd>{texte}</dd>
      {valeur !== null && (
        <dd className="projet__jauge" aria-hidden="true">
          <span style={{ inlineSize: `${largeurJauge(rapportDe(valeur))}%` }} />
        </dd>
      )}
      {detail && <dd className="projet__detail">{detail}</dd>}
    </div>
  );
}
