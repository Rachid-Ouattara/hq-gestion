-- ============================================================
-- HQ Gestion — Représentations par pays (facturation multi-pays)
-- Chaque représentation porte ses propres informations légales/fiscales,
-- utilisées en en-tête PDF des pro forma et factures émises sous son nom.
-- `parametres_entreprise` (singleton existant) reste inchangé et continue
-- de servir les bons de commande et bulletins de paie (documents internes,
-- non concernés par la facturation multi-pays).
-- ============================================================

CREATE TABLE IF NOT EXISTS parametres_representations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pays          TEXT NOT NULL,
  nom_legal     TEXT NOT NULL,
  adresse       TEXT,
  telephone     TEXT,
  email         TEXT,
  numero_fiscal TEXT,
  est_defaut    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Au plus une représentation par défaut.
CREATE UNIQUE INDEX IF NOT EXISTS idx_parametres_representations_defaut
  ON parametres_representations (est_defaut) WHERE est_defaut = true;

-- Reprise des coordonnées existantes comme première représentation par
-- défaut, pour que les pro forma/factures déjà émis conservent le même
-- en-tête PDF sans aucune action de l'utilisateur.
INSERT INTO parametres_representations (pays, nom_legal, adresse, telephone, email, numero_fiscal, est_defaut)
SELECT 'Burkina Faso', nom_legal, adresse, telephone, email, numero_fiscal, true
  FROM parametres_entreprise WHERE id = 1
  AND NOT EXISTS (SELECT 1 FROM parametres_representations);

ALTER TABLE commercial_devis ADD COLUMN IF NOT EXISTS representation_id UUID REFERENCES parametres_representations(id) ON DELETE SET NULL;
ALTER TABLE commercial_factures ADD COLUMN IF NOT EXISTS representation_id UUID REFERENCES parametres_representations(id) ON DELETE SET NULL;
