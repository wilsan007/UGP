import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Cloche } from "../ecrans/notifications/Cloche";
import { messageErreur } from "../shared/api/erreurs";
import { seDeconnecter } from "../shared/session/api";
import { oublierDonnees, useMoi } from "../shared/session/moi";
import { Icon, Mark } from "../shared/ui/icons";
import { BasculeTheme } from "../shared/ui/BasculeTheme";
import { Message } from "../shared/ui/Message";
import "./app.css";
import { Dock } from "./Dock";
import { EtatReseau } from "./EtatReseau";
import { Recherche } from "./Recherche";

/** L'enveloppe de toutes les pages : lien d'évitement, en-tête, bandeau du réseau, contenu, barre du bas. */
export function MiseEnPage() {
  const { t } = useTranslation();
  const requetes = useQueryClient();
  const naviguer = useNavigate();
  const { data: moi } = useMoi();
  const chemin = useRouterState({ select: (e) => e.resolvedLocation?.pathname ?? e.location.pathname });
  const contenu = useRef<HTMLElement>(null);
  const [recherche, definirRecherche] = useState(false);
  const [echecSortie, definirEchecSortie] = useState<string | null>(null);
  const [sortie, definirSortie] = useState(false);
  // Tant qu'une étape du compte manque, le serveur refuse tout : on ne propose aucun écran.
  const pret = moi && moi.etape === null ? moi : null;

  useEffect(() => {
    if (!pret) return;
    const touche = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        definirRecherche((ouverte) => !ouverte);
      }
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [pret]);

  // Changer d'écran amène le curseur en tête du nouveau, sauf s'il s'est déjà placé dans un champ.
  const precedent = useRef(chemin);
  useEffect(() => {
    if (precedent.current === chemin) return;
    precedent.current = chemin;
    if (!contenu.current?.contains(document.activeElement)) contenu.current?.focus();
  }, [chemin]);

  async function sortir() {
    definirEchecSortie(null);
    definirSortie(true);
    try {
      await seDeconnecter();
    } catch (erreur) {
      definirEchecSortie(messageErreur(erreur, t));
      return; // la session existe encore : on ne fait pas semblant d'être déconnecté
    } finally {
      definirSortie(false);
    }
    requetes.setQueryData(["moi"], null);
    oublierDonnees(requetes);
    await naviguer({ to: "/connexion" });
  }

  return (
    <div className="coque">
      <a className="evitement" href="#contenu">
        {t("commun.aller_au_contenu")}
      </a>
      <header className="entete">
        <Link to="/" className="entete__marque">
          <Mark size={36} />
          <span className="entete__texte">{t("app.nom")}</span>
        </Link>
        {pret && <span className="entete__organisation">{pret.organisation}</span>}
        <div className="entete__outils">
          {pret && (
            <button type="button" className="entete__recherche" onClick={() => definirRecherche(true)}>
              <Icon name="search" />
              <span className="entete__texte">{t("recherche.titre")}</span>
              <kbd className="entete__texte" aria-hidden="true">
                {t("recherche.raccourci")}
              </kbd>
            </button>
          )}
          <BasculeTheme />
          {pret && <Cloche />}
          {pret && (
            <Link to="/mon-compte" className="entete__compte">
              <Icon name="user" />
              <span className="visually-hidden">{t("compte.titre")}</span>
              <span className="entete__texte">{pret.nom}</span>
            </Link>
          )}
          {moi && (
            <button type="button" className="ghost" disabled={sortie} onClick={() => void sortir()}>
              <Icon name="logout" />
              <span className="entete__texte">{t("session.deconnexion")}</span>
            </button>
          )}
        </div>
      </header>
      <EtatReseau />
      <main id="contenu" ref={contenu} className="contenu" tabIndex={-1}>
        {echecSortie && <Message variante="danger">{echecSortie}</Message>}
        <Outlet />
      </main>
      {pret && <Dock moi={pret} chemin={chemin} />}
      {pret && recherche && <Recherche moi={pret} onFermer={() => definirRecherche(false)} />}
    </div>
  );
}
