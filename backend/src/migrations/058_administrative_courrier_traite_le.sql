-- Date de fin de traitement d'un courrier (passage a "traite", ou archivage
-- direct), pour mesurer les delais de traitement.
ALTER TABLE administrative_courrier ADD COLUMN IF NOT EXISTS traite_le TIMESTAMPTZ;

-- Reprise de l'existant : date du passage a "traite" dans le journal d'audit,
-- a defaut date d'archivage, a defaut derniere modification.
UPDATE administrative_courrier c
   SET traite_le = COALESCE(
         (SELECT min(a.created_at) FROM audit_log a
           WHERE a.entity_type = 'courrier' AND a.entity_id = c.id::text AND a.details->>'statut' = 'traite'),
         (SELECT min(a.created_at) FROM audit_log a
           WHERE a.entity_type = 'courrier' AND a.entity_id = c.id::text AND a.details->>'statut' = 'archive'),
         c.updated_at)
 WHERE c.statut IN ('traite', 'archive') AND c.traite_le IS NULL;

CREATE INDEX IF NOT EXISTS idx_admin_courrier_traite_le ON administrative_courrier (traite_le);
