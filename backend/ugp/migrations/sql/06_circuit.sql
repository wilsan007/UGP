-- Circuit de signature : supprimer une étape. Exécuté par ugp_owner après 05_derogations.sql, search_path = ugp.
-- Raison du DELETE : une étape du circuit n'est pas une preuve, c'est un réglage. Chaque demande soumise en a
-- sa propre copie (decaissement_etape), et `zz_audit` garde la ligne supprimée.
GRANT DELETE ON circuit_etape TO ugp_app;
CREATE POLICY supprimer ON circuit_etape FOR DELETE
  USING (org_id=app_org() AND app_centrale() AND app_role()='administrateur');

-- Sans aucune étape, plus aucune demande ne pourrait être soumise (CIRCUIT_ABSENT).
CREATE FUNCTION garde_circuit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('ugp:'||OLD.org_id, 0)); -- deux suppressions : l'une après l'autre
  IF NOT EXISTS (SELECT 1 FROM circuit_etape WHERE org_id=OLD.org_id) THEN PERFORM refuser('DERNIERE_ETAPE'); END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER garde AFTER DELETE ON circuit_etape FOR EACH ROW EXECUTE FUNCTION garde_circuit();
REVOKE EXECUTE ON FUNCTION garde_circuit() FROM PUBLIC;
