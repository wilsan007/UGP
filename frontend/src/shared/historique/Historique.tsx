import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { appeler } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { afficherInstant } from "../dates";
import { Bouton } from "../ui/Bouton";
import { Message } from "../ui/Message";
import { Squelette } from "../ui/Squelette";
import "./historique.css";

/** Une ligne du journal d'audit, telle que la rend `/api/projets/<id>/historique` (voir vues/historique.py). */
export interface LigneHistorique {
  id: number;
  survenu_le: string;
  acteur: string | null;
  adresse_ip: string | null;
  action: "INSERT" | "UPDATE" | "DELETE" | "SELECT";
  table_nom: string;
  objet: string | null;
  changements: { champ: string; avant: unknown; apres: unknown; avant_nom: string | null; apres_nom: string | null }[];
}

interface PageHistorique {
  lignes: LigneHistorique[];
  /** Vrai quand il reste des lignes plus anciennes : la page suivante se demande avec `?avant=<dernier id>`. */
  suite: boolean;
}

/**
 * L'historique d'un projet ou d'une tâche : qui a fait quoi, quand. Le serveur en donne 50 à la fois ;
 * « Afficher les 50 précédents » redemande la suite avec le curseur de la dernière ligne.
 */
export function Historique({ chemin, vide }: { chemin: string; vide: string }) {
  const { t } = useTranslation();
  const { data, error, fetchNextPage, hasNextPage, isFetchingNextPage, isPending } = useInfiniteQuery({
    queryKey: ["historique", chemin],
    queryFn: ({ pageParam, signal }) =>
      appeler<PageHistorique>(pageParam === undefined ? chemin : `${chemin}?avant=${pageParam}`, { signal }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (derniere) =>
      derniere.suite && derniere.lignes.length > 0 ? derniere.lignes[derniere.lignes.length - 1]!.id : undefined,
  });
  if (error) return <Message variante="danger">{messageErreur(error, t)}</Message>;
  if (isPending) return <Squelette lignes={3} />;
  const lignes = data.pages.flatMap((page) => page.lignes);
  if (lignes.length === 0) return <p className="muted">{vide}</p>;
  return (
    <>
      <ol className="historique">
        {lignes.map((ligne) => (
          <Ligne key={ligne.id} ligne={ligne} />
        ))}
      </ol>
      {hasNextPage && (
        <div className="historique__plus">
          <Bouton variante="secondaire" aria-busy={isFetchingNextPage || undefined} onClick={() => void fetchNextPage()}>
            {t("historique.plus")}
          </Bouton>
        </div>
      )}
    </>
  );
}

/** Un geste : ce qui a été fait, par qui et quand ; puis les champs changés, en clair. */
function Ligne({ ligne }: { ligne: LigneHistorique }) {
  const { t, i18n } = useTranslation();
  const nomTable = t(`table.${ligne.table_nom}`, { defaultValue: ligne.table_nom });
  const valeur = (brute: unknown, nom: string | null) =>
    nom ?? (brute === null || brute === "" ? t("audit.vide_valeur") : typeof brute === "object" ? JSON.stringify(brute) : String(brute));
  const champ = (nom: string) => t(`champ.${nom}`, { defaultValue: nom.replaceAll("_", " ") });
  return (
    <li data-testid="ligne-historique">
      <strong>
        {t(`audit.action_${ligne.action}`)} · {nomTable}
        {ligne.objet ? ` · ${ligne.objet}` : ""}
      </strong>
      <span className="muted">
        {afficherInstant(ligne.survenu_le, i18n.language)} · {ligne.acteur ?? t("audit.systeme")}
      </span>
      {ligne.changements.length > 0 && (
        <span className="historique__note">
          {ligne.changements
            .map((c) => {
              const avant = valeur(c.avant, c.avant_nom);
              const apres = valeur(c.apres, c.apres_nom);
              if (ligne.action === "INSERT") return `${champ(c.champ)} : ${apres}`;
              if (ligne.action === "DELETE") return `${champ(c.champ)} : ${avant}`;
              return `${champ(c.champ)} : ${avant} → ${apres}`;
            })
            .join(" ; ")}
        </span>
      )}
    </li>
  );
}
