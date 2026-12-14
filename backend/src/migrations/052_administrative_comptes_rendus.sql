-- ============================================================
-- HQ Gestion — Comptes rendus de réunion et suivi des actions décidées
-- Chaque rendez-vous de l'agenda peut recevoir un compte rendu (rédigé,
-- puis diffusé aux participants) et une liste d'actions : qui fait quoi,
-- pour quand, avec leur avancement.
-- ============================================================

ALTER TABLE administrative_agenda
  ADD COLUMN IF NOT EXISTS compte_rendu            TEXT,
  ADD COLUMN IF NOT EXISTS compte_rendu_par        UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS compte_rendu_le         TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS compte_rendu_diffuse_le TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS administrative_reunion_actions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agenda_id      UUID NOT NULL REFERENCES administrative_agenda(id) ON DELETE CASCADE,
  libelle        TEXT NOT NULL,
  responsable_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  echeance       DATE,
  statut         TEXT NOT NULL DEFAULT 'a_faire' CHECK (statut IN ('a_faire', 'en_cours', 'faite', 'abandonnee')),
  commentaire    TEXT,
  faite_le       TIMESTAMPTZ,
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reunion_actions_agenda ON administrative_reunion_actions(agenda_id);
CREATE INDEX IF NOT EXISTS idx_reunion_actions_responsable ON administrative_reunion_actions(responsable_id, statut);
