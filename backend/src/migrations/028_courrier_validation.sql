-- ============================================================
-- HQ Gestion — Circuit de validation des courriers sortants
-- Champ dédié, découplé du `statut` existant (nouveau/en_traitement/
-- traite/archive, partagé avec le courrier entrant) pour ne rien
-- changer à ce flux déjà en place. Ne s'applique qu'aux courriers
-- sortants (sens = 'sortant'), ignoré pour l'entrant.
-- ============================================================

ALTER TABLE administrative_courrier
  ADD COLUMN IF NOT EXISTS validation_statut TEXT
    CHECK (validation_statut IN ('en_attente', 'validee', 'rejetee')),
  ADD COLUMN IF NOT EXISTS validation_commentaire TEXT,
  ADD COLUMN IF NOT EXISTS valide_par UUID REFERENCES users(id) ON DELETE SET NULL;
