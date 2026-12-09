-- ============================================================
-- HQ Gestion — Refonte RH, module CTR (contrats et avenants)
-- Étend rh_employes/rh_contrats existants : avenants à date d'effet,
-- période d'essai, limites légales paramétrées (jamais codées en dur,
-- RG-CTR-01), modèles de contrat à champs de fusion, statut de signature.
-- ============================================================

ALTER TABLE rh_contrats
  ADD COLUMN IF NOT EXISTS motif TEXT,
  ADD COLUMN IF NOT EXISTS site_id UUID REFERENCES rh_sites(id),
  ADD COLUMN IF NOT EXISTS periode_essai_fin DATE,
  ADD COLUMN IF NOT EXISTS periode_essai_statut TEXT CHECK (periode_essai_statut IN ('en_cours', 'confirmee', 'rompue')),
  ADD COLUMN IF NOT EXISTS signe BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS signe_le DATE;

-- Paramètres légaux (durées, limites) — table dédiée plutôt que codés en
-- dur, en attendant la vraie UI de paramétrage du module ADM (plus loin
-- dans la séquence de refonte).
CREATE TABLE IF NOT EXISTS rh_parametres_contrats (
  id                       SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  periode_essai_jours_cdi  INTEGER NOT NULL DEFAULT 90,
  periode_essai_jours_cdd  INTEGER NOT NULL DEFAULT 30,
  cdd_duree_max_mois       INTEGER NOT NULL DEFAULT 24,
  cdd_renouvellements_max  INTEGER NOT NULL DEFAULT 2
);
INSERT INTO rh_parametres_contrats (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE SEQUENCE IF NOT EXISTS rh_avenants_numero_seq;

CREATE TABLE IF NOT EXISTS rh_contrats_avenants (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero           TEXT NOT NULL UNIQUE DEFAULT
    ('AVT-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('rh_avenants_numero_seq')::text, 4, '0')),
  contrat_id       UUID NOT NULL REFERENCES rh_contrats(id) ON DELETE CASCADE,
  type_modification TEXT NOT NULL CHECK (type_modification IN ('salaire', 'poste', 'duree', 'lieu')),
  ancienne_valeur  TEXT,
  nouvelle_valeur  TEXT,
  date_effet       DATE NOT NULL,
  applique         BOOLEAN NOT NULL DEFAULT FALSE,
  motif            TEXT,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rh_contrats_avenants_contrat ON rh_contrats_avenants(contrat_id);
CREATE INDEX IF NOT EXISTS idx_rh_contrats_avenants_pending ON rh_contrats_avenants(date_effet) WHERE applique = false;

-- Modèles de contrat à champs de fusion (US-CTR-09) — un par type,
-- éditable par l'administrateur depuis Paramètres.
CREATE TABLE IF NOT EXISTS rh_modeles_contrats (
  type_contrat TEXT PRIMARY KEY CHECK (type_contrat IN ('cdi', 'cdd', 'stage', 'consultant')),
  corps        TEXT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO rh_modeles_contrats (type_contrat, corps) VALUES
('cdi', 'CONTRAT DE TRAVAIL À DURÉE INDÉTERMINÉE

Entre les soussignés, {{entreprise}}, d''une part,
et {{nom}} {{prenom}}, matricule {{matricule}}, d''autre part,

il a été convenu ce qui suit :

Article 1 — Le présent contrat est conclu pour une durée indéterminée à compter du {{date_debut}}.
Article 2 — {{prenom}} {{nom}} est engagé(e) en qualité de {{poste}}, au sein de {{entite}}{{site_mention}}.
Article 3 — Le salaire de base mensuel est fixé à {{salaire_base}} FCFA.
Article 4 — Le présent contrat est soumis au Code du travail en vigueur et à la convention collective applicable.

Fait à ______________, le {{date_jour}}.')
ON CONFLICT (type_contrat) DO NOTHING;

INSERT INTO rh_modeles_contrats (type_contrat, corps) VALUES
('cdd', 'CONTRAT DE TRAVAIL À DURÉE DÉTERMINÉE

Entre les soussignés, {{entreprise}}, d''une part,
et {{nom}} {{prenom}}, matricule {{matricule}}, d''autre part,

il a été convenu ce qui suit :

Article 1 — Le présent contrat est conclu pour une durée déterminée, du {{date_debut}} au {{date_fin}}, pour le motif suivant : {{motif}}.
Article 2 — {{prenom}} {{nom}} est engagé(e) en qualité de {{poste}}, au sein de {{entite}}{{site_mention}}.
Article 3 — Le salaire de base mensuel est fixé à {{salaire_base}} FCFA.
Article 4 — Le présent contrat est soumis au Code du travail en vigueur et à la convention collective applicable.

Fait à ______________, le {{date_jour}}.')
ON CONFLICT (type_contrat) DO NOTHING;

INSERT INTO rh_modeles_contrats (type_contrat, corps) VALUES
('stage', 'CONVENTION DE STAGE

Entre les soussignés, {{entreprise}}, d''une part,
et {{nom}} {{prenom}}, d''autre part,

il a été convenu ce qui suit :

Article 1 — Le présent stage se déroule du {{date_debut}} au {{date_fin}}.
Article 2 — {{prenom}} {{nom}} est accueilli(e) en qualité de {{poste}}, au sein de {{entite}}{{site_mention}}.
Article 3 — Une indemnité de stage de {{salaire_base}} FCFA est accordée.

Fait à ______________, le {{date_jour}}.')
ON CONFLICT (type_contrat) DO NOTHING;

INSERT INTO rh_modeles_contrats (type_contrat, corps) VALUES
('consultant', 'CONTRAT DE PRESTATION — CONSULTANT

Entre les soussignés, {{entreprise}}, d''une part,
et {{nom}} {{prenom}}, d''autre part,

il a été convenu ce qui suit :

Article 1 — La présente prestation débute le {{date_debut}}{{date_fin_mention}}.
Article 2 — {{prenom}} {{nom}} intervient en qualité de {{poste}}, au sein de {{entite}}{{site_mention}}.
Article 3 — La rémunération est fixée à {{salaire_base}} FCFA.

Fait à ______________, le {{date_jour}}.')
ON CONFLICT (type_contrat) DO NOTHING;
