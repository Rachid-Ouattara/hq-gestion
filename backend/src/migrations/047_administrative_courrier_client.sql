-- ============================================================
-- HQ Gestion — Courrier sortant : rattachement optionnel à un
-- client commercial, pour pré-remplir son e-mail à l'envoi.
-- ============================================================

ALTER TABLE administrative_courrier
  ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES commercial_clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_admin_courrier_client ON administrative_courrier(client_id);
