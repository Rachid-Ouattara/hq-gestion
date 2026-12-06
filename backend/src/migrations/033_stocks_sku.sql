-- ============================================================
-- HQ Gestion — Codification unique des articles (SKU)
-- `reference` existait déjà (UNIQUE) mais restait optionnelle et jamais
-- générée automatiquement — un article pouvait rester sans code. Ajoute
-- une génération automatique (séquence, format ART-NNNNN) utilisée quand
-- aucune référence n'est fournie à la création ; un code existant reste
-- modifiable manuellement (ex. code-barres déjà imprimé).
-- ============================================================

CREATE SEQUENCE IF NOT EXISTS stocks_articles_reference_seq;

UPDATE stocks_articles SET reference = 'ART-' || lpad(nextval('stocks_articles_reference_seq')::text, 5, '0')
 WHERE reference IS NULL;

ALTER TABLE stocks_articles ALTER COLUMN reference SET NOT NULL;
