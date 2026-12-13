-- ============================================================
-- HQ Gestion — Circuit d'attribution (imputation) du courrier
-- La Direction ou le secrétariat confie un courrier à un responsable
-- principal (et éventuellement en copie à d'autres personnes ou
-- services), avec une consigne, des instructions et une échéance.
-- Chaque destinataire voit l'attribution, puis la marque traitée en
-- rédigeant un compte rendu. Tout le circuit reste tracé.
-- ============================================================

CREATE TABLE IF NOT EXISTS administrative_courrier_imputations (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  courrier_id  UUID NOT NULL REFERENCES administrative_courrier(id) ON DELETE CASCADE,
  de_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  a_user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Service visé, quand l'attribution a été faite à un service (le
  -- destinataire est alors son responsable).
  a_entite_id  UUID REFERENCES rh_entites(id) ON DELETE SET NULL,
  role         TEXT NOT NULL DEFAULT 'principal' CHECK (role IN ('principal', 'copie')),
  consigne     TEXT NOT NULL CHECK (consigne IN ('suite_a_donner', 'avis', 'signature', 'information', 'classement')),
  instructions TEXT,
  echeance     DATE,
  statut       TEXT NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'vue', 'traitee')),
  vue_le       TIMESTAMPTZ,
  traitee_le   TIMESTAMPTZ,
  compte_rendu TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_imputations_courrier ON administrative_courrier_imputations(courrier_id, created_at);
CREATE INDEX IF NOT EXISTS idx_admin_imputations_user ON administrative_courrier_imputations(a_user_id, statut);
