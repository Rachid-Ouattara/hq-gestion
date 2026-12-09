-- ============================================================
-- HQ Gestion — Refonte RH, module EMP (dossier du personnel)
-- Étend rh_employes en place (ne recrée jamais la table : référencée
-- massivement hors RH — formation, prospection). Ajoute l'historique à
-- date d'effet (RG-GEN-01) et le rattachement à la structure ORG.
-- ============================================================

-- Statuts (RG-EMP-01) — la contrainte doit être levée avant de réécrire
-- les valeurs, sans quoi l'UPDATE viole encore l'ancien CHECK.
ALTER TABLE rh_employes DROP CONSTRAINT IF EXISTS rh_employes_statut_check;
UPDATE rh_employes SET statut = 'sorti' WHERE statut = 'termine';
UPDATE rh_employes SET statut = 'conge_longue_duree' WHERE statut = 'conge';
ALTER TABLE rh_employes ADD CONSTRAINT rh_employes_statut_check
  CHECK (statut IN ('pre_embauche', 'actif', 'suspendu', 'conge_longue_duree', 'sorti'));
ALTER TABLE rh_employes ALTER COLUMN statut SET DEFAULT 'pre_embauche';

-- État civil
ALTER TABLE rh_employes
  ADD COLUMN IF NOT EXISTS sexe TEXT CHECK (sexe IN ('m', 'f')),
  ADD COLUMN IF NOT EXISTS lieu_naissance TEXT,
  ADD COLUMN IF NOT EXISTS nationalite TEXT;

-- Identité
ALTER TABLE rh_employes
  ADD COLUMN IF NOT EXISTS type_piece_identite TEXT CHECK (type_piece_identite IN ('cnib', 'passeport')),
  ADD COLUMN IF NOT EXISTS numero_piece_identite TEXT,
  ADD COLUMN IF NOT EXISTS date_expiration_piece DATE;

-- Contact
ALTER TABLE rh_employes
  ADD COLUMN IF NOT EXISTS telephone2 TEXT,
  ADD COLUMN IF NOT EXISTS ville TEXT,
  ADD COLUMN IF NOT EXISTS personne_urgence_nom TEXT,
  ADD COLUMN IF NOT EXISTS personne_urgence_telephone TEXT;

-- Situation familiale
ALTER TABLE rh_employes
  ADD COLUMN IF NOT EXISTS situation_matrimoniale TEXT CHECK (situation_matrimoniale IN ('celibataire', 'marie', 'divorce', 'veuf')),
  ADD COLUMN IF NOT EXISTS conjoint_nom TEXT;

CREATE TABLE IF NOT EXISTS rh_employes_enfants (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employe_id     UUID NOT NULL REFERENCES rh_employes(id) ON DELETE CASCADE,
  nom            TEXT NOT NULL,
  date_naissance DATE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rh_employes_enfants_employe ON rh_employes_enfants(employe_id);

-- Administratif
ALTER TABLE rh_employes
  ADD COLUMN IF NOT EXISTS numero_cnss TEXT,
  ADD COLUMN IF NOT EXISTS numero_ifu TEXT;

-- Affectation structurée — poste/departement (texte) conservés et rendus
-- optionnels : encore lus tels quels par formation/formateurs.routes.js
-- et prospection/groupes.routes.js.
ALTER TABLE rh_employes
  ADD COLUMN IF NOT EXISTS entite_id UUID REFERENCES rh_entites(id),
  ADD COLUMN IF NOT EXISTS site_id UUID REFERENCES rh_sites(id),
  ADD COLUMN IF NOT EXISTS poste_referentiel_id UUID REFERENCES rh_postes_referentiel(id),
  ADD COLUMN IF NOT EXISTS categorie TEXT,
  ADD COLUMN IF NOT EXISTS echelon TEXT;
ALTER TABLE rh_employes ALTER COLUMN poste DROP NOT NULL;

-- Bancaire
ALTER TABLE rh_employes
  ADD COLUMN IF NOT EXISTS mode_paiement TEXT CHECK (mode_paiement IN ('virement', 'mobile_money', 'especes')),
  ADD COLUMN IF NOT EXISTS banque TEXT,
  ADD COLUMN IF NOT EXISTS rib_ou_mobile TEXT;

-- Diplômes et compétences (texte libre)
ALTER TABLE rh_employes
  ADD COLUMN IF NOT EXISTS diplomes TEXT,
  ADD COLUMN IF NOT EXISTS langues TEXT,
  ADD COLUMN IF NOT EXISTS competences TEXT;

-- Matricule désormais auto-généré par séquence (jamais réutilisé, voir
-- RG-EMP-01/02) ; la colonne reste TEXT, la génération se fait côté route.
CREATE SEQUENCE IF NOT EXISTS rh_employes_matricule_seq;

-- Historique à date d'effet (RG-GEN-01) — peut contenir des changements
-- pas encore appliqués (date_effet future), appliqués chaque matin par
-- le job rhEffectiveDated.
CREATE TABLE IF NOT EXISTS rh_employes_historique (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employe_id      UUID NOT NULL REFERENCES rh_employes(id) ON DELETE CASCADE,
  champ           TEXT NOT NULL,
  ancienne_valeur TEXT,
  nouvelle_valeur TEXT,
  date_effet      DATE NOT NULL,
  applique        BOOLEAN NOT NULL DEFAULT FALSE,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rh_employes_historique_employe ON rh_employes_historique(employe_id);
CREATE INDEX IF NOT EXISTS idx_rh_employes_historique_pending ON rh_employes_historique(date_effet) WHERE applique = false;

-- Pièces jointes "classées par type" (US-EMP-04/05) — colonne additive sur
-- la table partagée, ignorée par les modules qui ne l'utilisent pas.
ALTER TABLE pieces_jointes ADD COLUMN IF NOT EXISTS categorie TEXT;
