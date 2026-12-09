-- ============================================================
-- HQ Gestion — Refonte RH, module ORG (structure organisationnelle)
-- Arborescence Direction > Département > Service, sites, référentiel des
-- postes, intérim de validation, historique des réorganisations.
-- Premier module de la refonte RH (voir docs/Application RH —
-- Spécification fonctionnelle et user stories.docx, section 6).
-- ============================================================

CREATE TABLE rh_entites (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nom            TEXT NOT NULL,
  type           TEXT NOT NULL CHECK (type IN ('direction', 'departement', 'service')),
  parent_id      UUID REFERENCES rh_entites(id),
  responsable_id UUID REFERENCES rh_employes(id) ON DELETE SET NULL,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE rh_sites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nom        TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('siege', 'agence', 'chantier', 'autre')),
  ville      TEXT NOT NULL,
  adresse    TEXT,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Référentiel des postes (définition de fonction : intitulé, catégorie,
-- échelon). Ne pas confondre avec `rh_postes` (offre de recrutement,
-- migration 017) — concept distinct, pont prévu au chantier REC (R3).
CREATE TABLE rh_postes_referentiel (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intitule     TEXT NOT NULL,
  categorie    TEXT,
  echelon      TEXT,
  fiche_poste  TEXT,
  entite_id    UUID REFERENCES rh_entites(id),
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE rh_interims (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entite_id      UUID NOT NULL REFERENCES rh_entites(id),
  titulaire_id   UUID NOT NULL REFERENCES rh_employes(id),
  interimaire_id UUID NOT NULL REFERENCES rh_employes(id),
  date_debut     DATE NOT NULL,
  date_fin       DATE NOT NULL,
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (date_fin >= date_debut)
);

CREATE TABLE rh_entites_historique (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entite_id       UUID NOT NULL REFERENCES rh_entites(id),
  champ           TEXT NOT NULL,
  ancienne_valeur TEXT,
  nouvelle_valeur TEXT,
  date_effet      DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_rh_entites_parent ON rh_entites(parent_id);
CREATE INDEX idx_rh_postes_referentiel_entite ON rh_postes_referentiel(entite_id);
CREATE INDEX idx_rh_interims_entite ON rh_interims(entite_id);
CREATE INDEX idx_rh_entites_historique_entite ON rh_entites_historique(entite_id);
