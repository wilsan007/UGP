-- Vitesse de lecture, suite : les pièces d'un projet, d'un don ou d'un dossier se trouvaient en relisant tout le registre.
-- Exécuté par ugp_owner après 23_vitesse.sql, search_path = ugp.
CREATE INDEX ix_document_projet ON document (projet_id) WHERE projet_id IS NOT NULL;
CREATE INDEX ix_document_don ON document (don_id) WHERE don_id IS NOT NULL;
CREATE INDEX ix_document_dossier ON document (dossier_id) WHERE dossier_id IS NOT NULL;
