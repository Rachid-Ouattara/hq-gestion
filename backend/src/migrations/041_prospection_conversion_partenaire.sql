-- ============================================================
-- HQ Gestion — Passage automatique prospection → école partenaire
-- Rapport ERP du 17/11/2026, §6.1 :
--  * identifiant unique lisible pour chaque école partenaire (ECO-00001) ;
--  * pays et adresse saisis dès la prospection, pour être transférés
--    vers le dossier partenaire au lieu d'être ressaisis.
-- ============================================================

ALTER TABLE prospection_ecoles_cibles
  ADD COLUMN IF NOT EXISTS pays    TEXT,
  ADD COLUMN IF NOT EXISTS adresse TEXT;

CREATE SEQUENCE IF NOT EXISTS formation_ecoles_code_seq;

ALTER TABLE formation_ecoles ADD COLUMN IF NOT EXISTS code TEXT;

-- Rétro-attribution aux écoles existantes, dans l'ordre de création.
WITH o AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn FROM formation_ecoles
)
UPDATE formation_ecoles f
   SET code = 'ECO-' || lpad(o.rn::text, 5, '0')
  FROM o
 WHERE f.id = o.id;

SELECT setval('formation_ecoles_code_seq',
              GREATEST((SELECT count(*) FROM formation_ecoles), 1),
              (SELECT count(*) > 0 FROM formation_ecoles));

ALTER TABLE formation_ecoles
  ALTER COLUMN code SET DEFAULT ('ECO-' || lpad(nextval('formation_ecoles_code_seq')::text, 5, '0')),
  ALTER COLUMN code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_formation_ecoles_code ON formation_ecoles(code);
