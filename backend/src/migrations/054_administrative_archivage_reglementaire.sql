-- ============================================================
-- HQ Gestion — Archivage réglementaire
--  * Durée de conservation (en années, à compter de la clôture) et sort
--    final de chaque dossier : destruction, versement aux archives
--    historiques ou conservation définitive. À échéance, le secrétariat
--    est alerté ; la Direction exécute le sort final avec la référence
--    du procès-verbal. Le dossier passe alors « détruit » ou « versé » :
--    rien n'est supprimé de l'ERP (traçabilité).
--  * Prêts des dossiers physiques : emprunteur, motif, retour prévu,
--    retour effectif ; relances en cas de retard.
-- ============================================================

ALTER TABLE administrative_archives
  ADD COLUMN IF NOT EXISTS duree_conservation_ans INTEGER CHECK (duree_conservation_ans IS NULL OR duree_conservation_ans BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS sort_final        TEXT CHECK (sort_final IN ('destruction', 'versement', 'conservation')),
  ADD COLUMN IF NOT EXISTS sort_execute_le   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sort_execute_par  UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sort_pv_reference TEXT,
  ADD COLUMN IF NOT EXISTS dua_alerte_le     DATE;

ALTER TABLE administrative_archives DROP CONSTRAINT IF EXISTS administrative_archives_statut_check;
ALTER TABLE administrative_archives
  ADD CONSTRAINT administrative_archives_statut_check CHECK (statut IN ('ouvert', 'clos', 'detruit', 'verse'));

CREATE TABLE IF NOT EXISTS administrative_archives_prets (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  archive_id         UUID NOT NULL REFERENCES administrative_archives(id) ON DELETE CASCADE,
  emprunteur_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  motif              TEXT,
  date_pret          TIMESTAMPTZ NOT NULL DEFAULT now(),
  date_retour_prevue DATE NOT NULL,
  date_retour        TIMESTAMPTZ,
  pret_par           UUID REFERENCES users(id) ON DELETE SET NULL,
  retour_recu_par    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_archives_prets_archive ON administrative_archives_prets(archive_id, date_retour);
-- Un seul prêt en cours par dossier.
CREATE UNIQUE INDEX IF NOT EXISTS uq_archives_pret_en_cours ON administrative_archives_prets(archive_id) WHERE date_retour IS NULL;
