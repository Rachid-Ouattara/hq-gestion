-- ============================================================
-- HQ Gestion — Administratif : hiérarchie de dossiers (Classement
-- & Archivage) + rattachement optionnel à un client commercial.
-- ============================================================

ALTER TABLE administrative_archives
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES administrative_archives(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES commercial_clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_admin_archives_parent ON administrative_archives(parent_id);
CREATE INDEX IF NOT EXISTS idx_admin_archives_client ON administrative_archives(client_id);
