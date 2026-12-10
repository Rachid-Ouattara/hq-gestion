-- ============================================================
-- HQ Gestion — Numérotation « PF » des pro forma
-- Rapport ERP du 17/11/2026, §4.3 : la terminologie « Pro forma »
-- s'applique aussi au numéro imprimé sur les documents. Les nouveaux
-- pro forma sont numérotés PF-AAAA-NNNN (même compteur, qui continue) ;
-- les pro forma existants conservent leur numéro DEV-… déjà communiqué
-- aux clients.
-- ============================================================

ALTER TABLE commercial_devis
  ALTER COLUMN numero SET DEFAULT
    ('PF-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('commercial_devis_numero_seq')::text, 4, '0'));
