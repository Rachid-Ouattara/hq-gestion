-- ============================================================
-- HQ Gestion — Suivi budgétaire par mission de prospection
-- Une "mission" = une campagne (prospection_campagnes). Le budget prévu
-- est réparti par catégorie de dépense ; les dépenses réelles sont
-- rattachées à une catégorie pour permettre le récapitulatif post-mission
-- (budget initial / dépenses réelles / reste disponible / dépassement).
-- ============================================================

CREATE TABLE IF NOT EXISTS prospection_budgets_lignes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campagne_id    UUID NOT NULL REFERENCES prospection_campagnes(id) ON DELETE CASCADE,
  categorie      TEXT NOT NULL CHECK (categorie IN ('communication', 'transport', 'hebergement', 'restauration', 'materiel', 'autre')),
  montant_prevu  NUMERIC(14,2) NOT NULL CHECK (montant_prevu >= 0),
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campagne_id, categorie)
);

CREATE TABLE IF NOT EXISTS prospection_depenses (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campagne_id   UUID NOT NULL REFERENCES prospection_campagnes(id) ON DELETE CASCADE,
  categorie     TEXT NOT NULL CHECK (categorie IN ('communication', 'transport', 'hebergement', 'restauration', 'materiel', 'autre')),
  libelle       TEXT NOT NULL,
  montant       NUMERIC(14,2) NOT NULL CHECK (montant > 0),
  date_depense  DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prospection_depenses_campagne ON prospection_depenses(campagne_id);
