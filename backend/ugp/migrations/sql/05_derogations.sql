-- Dérogations. Exécuté par ugp_owner après 04_gardes.sql, search_path = ugp.
-- Une dérogation vaut pour un contrôle, un décaissement ET un montant (plan, §7.2) : après une hausse du
-- montant, l'ancienne ne vaut plus et l'on doit pouvoir en demander une autre.
ALTER TABLE derogation DROP CONSTRAINT derogation_decaissement_id_controle_key;
ALTER TABLE derogation ADD CONSTRAINT uq_derogation_montant UNIQUE (decaissement_id, controle, montant_vise);
