-- ============================================================
-- HQ Gestion — Demandes d'attestation des employés
-- Un employé demande une attestation (travail, salaire, présence,
-- autre) depuis son espace ; le secrétariat la délivre — le texte est
-- produit à partir du dossier RH et le PDF signé est conservé tel quel
-- (pièce jointe) — ou la refuse avec un motif.
-- ============================================================

CREATE SEQUENCE IF NOT EXISTS administrative_attestations_numero_seq;

CREATE TABLE IF NOT EXISTS administrative_attestations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero           TEXT NOT NULL UNIQUE DEFAULT
    ('ATT-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('administrative_attestations_numero_seq')::text, 4, '0')),
  employe_id       UUID NOT NULL REFERENCES rh_employes(id) ON DELETE CASCADE,
  demandeur_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  type             TEXT NOT NULL CHECK (type IN ('travail', 'salaire', 'presence', 'autre')),
  motif            TEXT,
  statut           TEXT NOT NULL DEFAULT 'soumise' CHECK (statut IN ('soumise', 'delivree', 'rejetee')),
  commentaire      TEXT,
  traite_par       UUID REFERENCES users(id) ON DELETE SET NULL,
  traite_le        TIMESTAMPTZ,
  signataire_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  signataire_titre TEXT,
  lieu             TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attestations_statut ON administrative_attestations(statut);
CREATE INDEX IF NOT EXISTS idx_attestations_employe ON administrative_attestations(employe_id);
