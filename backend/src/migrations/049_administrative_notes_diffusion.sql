-- ============================================================
-- HQ Gestion — Notes de service : destinataires réels et accusés de lecture
-- Le champ `destinataires` était un texte libre et la diffusion ne
-- prévenait que la Direction et le secrétariat. Désormais :
--  * ciblage : tout le personnel, ou une sélection de personnes, de
--    services (sous-services compris) et de rôles (`cibles`) ;
--  * à la diffusion, la liste des personnes visées est figée dans
--    administrative_notes_destinataires ; chacune est notifiée ;
--  * `lu_le` : accusé de lecture, posé à l'ouverture de la note.
-- `destinataires` (texte) reste comme libellé affiché.
-- ============================================================

ALTER TABLE administrative_notes
  ADD COLUMN IF NOT EXISTS tout_le_personnel BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS cibles JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS diffusee_le TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS administrative_notes_destinataires (
  note_id    UUID NOT NULL REFERENCES administrative_notes(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lu_le      TIMESTAMPTZ,
  relance_le TIMESTAMPTZ,
  PRIMARY KEY (note_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_notes_dest_user ON administrative_notes_destinataires(user_id);
