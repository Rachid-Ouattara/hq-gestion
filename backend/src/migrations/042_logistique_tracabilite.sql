-- ============================================================
-- HQ Gestion — Logistique : traçabilité complète des équipements
-- Rapport ERP du 17/11/2026, §7.2 « Traçabilité » et « Historique » :
--  * lien optionnel avec l'article de stock d'origine (acquisition →
--    entrée en stock → sortie → installation dans une école) ;
--  * journal des mouvements de chaque équipement (installation,
--    transfert de salle/école, changement d'état), alimenté par un
--    trigger pour ne manquer aucune modification, quel que soit l'écran
--    qui la fait (Logistique, Formation, Maintenance).
--
-- L'auteur et le commentaire d'un mouvement sont transmis par la
-- transaction appelante via set_config('hq.user_id' / 'hq.commentaire',
-- …, true) — portée limitée à la transaction, donc sans fuite entre
-- connexions du pool.
-- ============================================================

ALTER TABLE formation_equipements
  ADD COLUMN IF NOT EXISTS article_id        UUID REFERENCES stocks_articles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS date_acquisition  DATE;

CREATE TABLE IF NOT EXISTS logistique_mouvements (
  id             BIGSERIAL PRIMARY KEY,
  equipement_id  UUID NOT NULL REFERENCES formation_equipements(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('installation','transfert','changement_etat')),
  salle_avant_id UUID REFERENCES formation_salles(id) ON DELETE SET NULL,
  salle_apres_id UUID REFERENCES formation_salles(id) ON DELETE SET NULL,
  etat_avant     TEXT,
  etat_apres     TEXT,
  commentaire    TEXT,
  user_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_logistique_mouvements_equipement ON logistique_mouvements(equipement_id, created_at);

CREATE OR REPLACE FUNCTION logistique_trace_equipement() RETURNS trigger AS $$
DECLARE
  v_user UUID := NULLIF(current_setting('hq.user_id', true), '')::uuid;
  v_comment TEXT := NULLIF(current_setting('hq.commentaire', true), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO logistique_mouvements (equipement_id, type, salle_apres_id, etat_apres, commentaire, user_id)
    VALUES (NEW.id, 'installation', NEW.salle_id, NEW.etat, v_comment, v_user);
  ELSE
    IF NEW.salle_id IS DISTINCT FROM OLD.salle_id THEN
      INSERT INTO logistique_mouvements (equipement_id, type, salle_avant_id, salle_apres_id, commentaire, user_id)
      VALUES (NEW.id, 'transfert', OLD.salle_id, NEW.salle_id, v_comment, v_user);
    END IF;
    IF NEW.etat IS DISTINCT FROM OLD.etat THEN
      INSERT INTO logistique_mouvements (equipement_id, type, etat_avant, etat_apres, commentaire, user_id)
      VALUES (NEW.id, 'changement_etat', OLD.etat, NEW.etat, v_comment, v_user);
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_logistique_trace_equipement ON formation_equipements;
CREATE TRIGGER trg_logistique_trace_equipement
  AFTER INSERT OR UPDATE OF salle_id, etat ON formation_equipements
  FOR EACH ROW EXECUTE FUNCTION logistique_trace_equipement();

-- Point de départ de l'historique pour les équipements déjà déployés.
INSERT INTO logistique_mouvements (equipement_id, type, salle_apres_id, etat_apres, commentaire, created_at)
SELECT e.id, 'installation', e.salle_id, e.etat, 'Équipement existant avant la mise en place de l''historique',
       COALESCE(e.date_installation::timestamptz, e.created_at)
  FROM formation_equipements e
 WHERE NOT EXISTS (SELECT 1 FROM logistique_mouvements m WHERE m.equipement_id = e.id);
