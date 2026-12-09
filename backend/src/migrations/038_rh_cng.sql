-- Module CNG — Congés et absences (refonte RH, R1)

CREATE TABLE IF NOT EXISTS rh_types_absence (
  code                 TEXT PRIMARY KEY,
  libelle              TEXT NOT NULL,
  decompte_solde       BOOLEAN NOT NULL DEFAULT FALSE,
  impact_paie          TEXT NOT NULL DEFAULT 'aucun'
                       CHECK (impact_paie IN ('maintien', 'retenue_prorata', 'selon_regles', 'aucun')),
  justificatif_requis  BOOLEAN NOT NULL DEFAULT FALSE,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO rh_types_absence (code, libelle, decompte_solde, impact_paie, justificatif_requis) VALUES
  ('conge_annuel', 'Congé annuel payé', TRUE, 'maintien', FALSE),
  ('permission_exceptionnelle', 'Permission exceptionnelle', FALSE, 'maintien', TRUE),
  ('conge_maladie', 'Congé maladie', FALSE, 'selon_regles', TRUE),
  ('conge_maternite', 'Congé de maternité', FALSE, 'selon_regles', TRUE),
  ('absence_non_remuneree', 'Absence non rémunérée', FALSE, 'retenue_prorata', FALSE),
  ('mission_formation', 'Mission / formation externe', FALSE, 'aucun', TRUE),
  ('absence_non_justifiee', 'Absence non justifiée', FALSE, 'retenue_prorata', FALSE),
  ('autre', 'Autre', FALSE, 'aucun', FALSE)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS rh_parametres_conges (
  id                                SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  jours_acquis_par_mois             NUMERIC(4,2) NOT NULL DEFAULT 2.0,
  report_max_jours                  NUMERIC(5,1) NOT NULL DEFAULT 6,
  anticipation_autorisee            BOOLEAN NOT NULL DEFAULT FALSE,
  permission_exceptionnelle_jours_max INT NOT NULL DEFAULT 3,
  jours_repos_hebdo                 INT[] NOT NULL DEFAULT '{0}'
);
INSERT INTO rh_parametres_conges (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS rh_jours_feries (
  date     DATE PRIMARY KEY,
  libelle  TEXT NOT NULL
);

INSERT INTO rh_jours_feries (date, libelle) VALUES
  ('2026-01-01', 'Jour de l''An'),
  ('2026-03-08', 'Journée internationale de la femme'),
  ('2026-05-01', 'Fête du Travail'),
  ('2026-08-04', 'Anniversaire de la Révolution'),
  ('2026-08-05', 'Fête de l''Indépendance'),
  ('2026-08-15', 'Assomption'),
  ('2026-11-01', 'Toussaint'),
  ('2026-12-25', 'Noël'),
  ('2027-01-01', 'Jour de l''An'),
  ('2027-03-08', 'Journée internationale de la femme'),
  ('2027-05-01', 'Fête du Travail'),
  ('2027-08-04', 'Anniversaire de la Révolution'),
  ('2027-08-05', 'Fête de l''Indépendance'),
  ('2027-08-15', 'Assomption'),
  ('2027-11-01', 'Toussaint'),
  ('2027-12-25', 'Noël')
ON CONFLICT (date) DO NOTHING;

CREATE TABLE IF NOT EXISTS rh_soldes_conges (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employe_id              UUID NOT NULL REFERENCES rh_employes(id),
  annee                   INT NOT NULL,
  acquis                  NUMERIC(6,2) NOT NULL DEFAULT 0,
  pris                    NUMERIC(6,2) NOT NULL DEFAULT 0,
  ajustement              NUMERIC(6,2) NOT NULL DEFAULT 0,
  report_annee_precedente NUMERIC(6,2) NOT NULL DEFAULT 0,
  dernier_mois_acquis     TEXT,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employe_id, annee)
);

CREATE TABLE IF NOT EXISTS rh_soldes_conges_historique (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  solde_id    UUID NOT NULL REFERENCES rh_soldes_conges(id) ON DELETE CASCADE,
  ajustement  NUMERIC(6,2) NOT NULL,
  motif       TEXT NOT NULL,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE rh_conges
  ADD COLUMN IF NOT EXISTS type_absence_code TEXT REFERENCES rh_types_absence(code),
  ADD COLUMN IF NOT EXISTS demi_journee TEXT CHECK (demi_journee IN ('matin', 'apres_midi')),
  ADD COLUMN IF NOT EXISTS justificatif_statut TEXT NOT NULL DEFAULT 'non_requis'
    CHECK (justificatif_statut IN ('non_requis', 'en_attente', 'fourni')),
  ADD COLUMN IF NOT EXISTS rappel_demande_le TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rappel_motif TEXT;

UPDATE rh_conges SET type_absence_code = CASE type_conge
  WHEN 'annuel' THEN 'conge_annuel'
  WHEN 'maladie' THEN 'conge_maladie'
  WHEN 'maternite' THEN 'conge_maternite'
  WHEN 'paternite' THEN 'permission_exceptionnelle'
  WHEN 'sans_solde' THEN 'absence_non_remuneree'
  ELSE 'autre'
END
WHERE type_absence_code IS NULL;

ALTER TABLE rh_conges DROP CONSTRAINT IF EXISTS rh_conges_statut_check;
ALTER TABLE rh_conges ADD CONSTRAINT rh_conges_statut_check
  CHECK (statut IN ('brouillon', 'soumise', 'validee', 'rejetee', 'annulee', 'annulation_demandee'));
