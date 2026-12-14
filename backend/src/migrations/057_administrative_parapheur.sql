-- Parapheur electronique : circuit de visas puis signature d'un courrier
-- sortant ou d'une note de service. Le contenu est verrouille pendant le
-- circuit ; a la signature, une empreinte SHA-256 du contenu et un code de
-- verification sont enregistres (repris sur le PDF de la lettre).

CREATE TABLE IF NOT EXISTS administrative_parapheurs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type       TEXT NOT NULL CHECK (entity_type IN ('courrier', 'note')),
  entity_id         UUID NOT NULL,
  statut            TEXT NOT NULL DEFAULT 'en_cours'
                      CHECK (statut IN ('en_cours', 'signe', 'rejete', 'annule')),
  initie_par        UUID REFERENCES users(id) ON DELETE SET NULL,
  message           TEXT,
  empreinte         TEXT,
  code_verification TEXT UNIQUE,
  termine_le        TIMESTAMPTZ,
  annule_par        UUID REFERENCES users(id) ON DELETE SET NULL,
  motif_annulation  TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un seul circuit en cours ou signe par document.
CREATE UNIQUE INDEX IF NOT EXISTS uq_parapheur_actif
  ON administrative_parapheurs (entity_type, entity_id)
  WHERE statut IN ('en_cours', 'signe');
CREATE INDEX IF NOT EXISTS idx_parapheur_entite ON administrative_parapheurs (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS administrative_parapheur_etapes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parapheur_id UUID NOT NULL REFERENCES administrative_parapheurs(id) ON DELETE CASCADE,
  ordre        INTEGER NOT NULL,
  type         TEXT NOT NULL CHECK (type IN ('visa', 'signature')),
  user_id      UUID NOT NULL REFERENCES users(id),
  statut       TEXT NOT NULL DEFAULT 'a_venir'
                 CHECK (statut IN ('a_venir', 'en_attente', 'approuve', 'rejete', 'annule')),
  commentaire  TEXT,
  recu_le      TIMESTAMPTZ,
  decide_le    TIMESTAMPTZ,
  UNIQUE (parapheur_id, ordre)
);

CREATE INDEX IF NOT EXISTS idx_parapheur_etapes_attente
  ON administrative_parapheur_etapes (user_id) WHERE statut = 'en_attente';
