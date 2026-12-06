-- ============================================================
-- HQ Gestion — Module Logistique (vue consolidée des équipements déployés)
-- Ajoute le pays sur les écoles partenaires (absent jusqu'ici, l'activité
-- étant jusqu'à présent mono-pays) pour permettre un filtrage par pays
-- dans le nouveau module Logistique, qui consolide les équipements déjà
-- suivis par école/salle (formation_equipements) sans dupliquer la donnée.
-- ============================================================

ALTER TABLE formation_ecoles ADD COLUMN IF NOT EXISTS pays TEXT NOT NULL DEFAULT 'Burkina Faso';
CREATE INDEX IF NOT EXISTS idx_formation_ecoles_pays ON formation_ecoles(pays);
