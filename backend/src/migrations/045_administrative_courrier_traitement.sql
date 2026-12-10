-- ============================================================
-- HQ Gestion — Courrier : enrichissement du traitement
-- Priorité, échéance, affectation à un responsable, et lien
-- réponse sortante → courrier entrant d'origine.
-- ============================================================

ALTER TABLE administrative_courrier
  ADD COLUMN IF NOT EXISTS priorite      TEXT NOT NULL DEFAULT 'normale' CHECK (priorite IN ('normale', 'urgente')),
  ADD COLUMN IF NOT EXISTS date_echeance DATE,
  ADD COLUMN IF NOT EXISTS assigne_a     UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reponse_a     UUID REFERENCES administrative_courrier(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_admin_courrier_assigne  ON administrative_courrier(assigne_a);
CREATE INDEX IF NOT EXISTS idx_admin_courrier_echeance ON administrative_courrier(date_echeance);
