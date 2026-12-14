-- ============================================================
-- HQ Gestion — Agenda : salles de réunion, conflits et rappels
--  * Salles gérées par le secrétariat ; un rendez-vous peut réserver une
--    salle, refusée si elle est déjà prise sur le créneau.
--  * Rappels envoyés une seule fois, ~24 h puis ~1 h avant le début
--    (horodatage de l'envoi pour ne pas répéter).
-- ============================================================

CREATE TABLE IF NOT EXISTS administrative_salles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nom         TEXT NOT NULL UNIQUE,
  capacite    INTEGER CHECK (capacite IS NULL OR capacite > 0),
  equipements TEXT,
  actif       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE administrative_agenda
  ADD COLUMN IF NOT EXISTS salle_id         UUID REFERENCES administrative_salles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rappel_veille_le TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rappel_heure_le  TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_admin_agenda_salle ON administrative_agenda(salle_id, date_debut);
