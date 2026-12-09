-- Extension du moteur de validation générique (RG-GEN-03) : circuits à
-- plusieurs niveaux, configurables par (module, type d'entité, variante),
-- avec résolution hiérarchique ou par rôle, et relances automatiques.
-- Rétro-compatible : sans ligne de configuration, le comportement reste
-- celui d'avant (une seule validation à un niveau).

CREATE TABLE IF NOT EXISTS validation_circuits (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_code           TEXT NOT NULL,
  entity_type           TEXT NOT NULL,
  type_cle              TEXT,
  niveau                INT NOT NULL CHECK (niveau > 0),
  mode                  TEXT NOT NULL CHECK (mode IN ('hierarchique', 'role')),
  role_code             TEXT,
  delai_relance_heures  INT NOT NULL DEFAULT 72,
  CHECK (mode <> 'role' OR role_code IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_validation_circuits
  ON validation_circuits (module_code, entity_type, COALESCE(type_cle, ''), niveau);

ALTER TABLE validations
  ADD COLUMN IF NOT EXISTS niveau_courant INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS niveau_total INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS type_cle TEXT,
  ADD COLUMN IF NOT EXISTS valideur_employe_id UUID,
  ADD COLUMN IF NOT EXISTS valideur_role_code TEXT,
  ADD COLUMN IF NOT EXISTS nombre_relances INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS derniere_relance_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS validations_etapes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  validation_id UUID NOT NULL REFERENCES validations(id) ON DELETE CASCADE,
  niveau        INT NOT NULL,
  decision      TEXT NOT NULL CHECK (decision IN ('validated', 'rejected')),
  decided_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  comment       TEXT,
  decided_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_validations_etapes_validation ON validations_etapes(validation_id);
