-- ============================================================
-- HQ Gestion — Emploi du temps hebdomadaire par classe + génération
-- automatique des séances calendaires (planning des formateurs).
-- Une ligne d'emploi du temps est un créneau récurrent (jour de semaine +
-- horaire) pour une classe donnée ; la génération projette ce créneau sur
-- des dates calendaires concrètes en créant des formation_seances, avec
-- détection de conflit (formateur ou salle déjà occupé·e sur le créneau).
-- ============================================================

CREATE TABLE IF NOT EXISTS formation_emplois_du_temps (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  classe_id    UUID NOT NULL REFERENCES formation_classes(id) ON DELETE CASCADE,
  domaine      TEXT NOT NULL CHECK (domaine IN ('ia', 'informatique', 'robotique', 'drone')),
  jour_semaine INTEGER NOT NULL CHECK (jour_semaine BETWEEN 1 AND 7), -- ISO : 1 = lundi .. 7 = dimanche
  heure_debut  TIME NOT NULL,
  heure_fin    TIME NOT NULL,
  salle_id     UUID NOT NULL REFERENCES formation_salles(id),
  formateur_id UUID NOT NULL REFERENCES rh_employes(id),
  actif        BOOLEAN NOT NULL DEFAULT TRUE,
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (heure_fin > heure_debut)
);

CREATE INDEX IF NOT EXISTS idx_formation_edt_classe ON formation_emplois_du_temps(classe_id);
CREATE INDEX IF NOT EXISTS idx_formation_edt_formateur ON formation_emplois_du_temps(formateur_id);
CREATE INDEX IF NOT EXISTS idx_formation_edt_actif ON formation_emplois_du_temps(actif);

-- Lien vers le créneau d'origine, pour une génération idempotente (ne pas
-- recréer une séance déjà générée pour ce créneau à cette date).
ALTER TABLE formation_seances ADD COLUMN IF NOT EXISTS emploi_du_temps_id UUID REFERENCES formation_emplois_du_temps(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_formation_seances_edt ON formation_seances(emploi_du_temps_id);
