-- ============================================================
-- HQ Gestion — Achats : affectation des demandes d'achat
-- Rapport ERP du 17/11/2026, §3 « Identification du responsable » et
-- « Suivi du traitement » : chaque demande peut être imputée à un
-- collaborateur et/ou à un service, avec la date d'affectation.
-- ============================================================

ALTER TABLE demandes_achat
  ADD COLUMN IF NOT EXISTS responsable_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS service_id     UUID REFERENCES rh_entites(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS affectee_le    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS affectee_par   UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_demandes_responsable ON demandes_achat(responsable_id);
