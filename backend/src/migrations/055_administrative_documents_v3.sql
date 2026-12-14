-- ============================================================
-- HQ Gestion — Documents administratifs : types, rattachement, versions
--  * Types de documents gérés par le secrétariat (table) au lieu d'une
--    liste figée dans le code ; les cinq types existants sont repris.
--  * Rattachement d'un document à un employé, un client ou un
--    fournisseur.
--  * Versions : « nouvelle version » fige l'état courant (numéro, dates,
--    statut, fichiers) et le document repart en version n+1.
-- ============================================================

CREATE TABLE IF NOT EXISTS administrative_types_documents (
  code       TEXT PRIMARY KEY,
  libelle    TEXT NOT NULL,
  actif      BOOLEAN NOT NULL DEFAULT TRUE,
  ordre      INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO administrative_types_documents (code, libelle, ordre) VALUES
  ('contrat', 'Contrat', 10),
  ('certificat', 'Certificat', 20),
  ('proces_verbal', 'Procès-verbal', 30),
  ('attestation', 'Attestation', 40),
  ('autre', 'Autre', 1000)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE administrative_documents DROP CONSTRAINT IF EXISTS administrative_documents_type_document_check;
ALTER TABLE administrative_documents DROP CONSTRAINT IF EXISTS fk_documents_type;
ALTER TABLE administrative_documents
  ADD CONSTRAINT fk_documents_type FOREIGN KEY (type_document) REFERENCES administrative_types_documents(code) ON UPDATE CASCADE;

ALTER TABLE administrative_documents
  ADD COLUMN IF NOT EXISTS employe_id     UUID REFERENCES rh_employes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS client_id      UUID REFERENCES commercial_clients(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fournisseur_id UUID REFERENCES fournisseurs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS version        INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_admin_documents_employe ON administrative_documents(employe_id);
CREATE INDEX IF NOT EXISTS idx_admin_documents_client ON administrative_documents(client_id);
CREATE INDEX IF NOT EXISTS idx_admin_documents_fournisseur ON administrative_documents(fournisseur_id);

CREATE TABLE IF NOT EXISTS administrative_documents_versions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id     UUID NOT NULL REFERENCES administrative_documents(id) ON DELETE CASCADE,
  version         INTEGER NOT NULL,
  titre           TEXT NOT NULL,
  date_document   DATE,
  date_expiration DATE,
  statut          TEXT,
  commentaire     TEXT,
  remplacee_par   UUID REFERENCES users(id) ON DELETE SET NULL,
  remplacee_le    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_id, version)
);
