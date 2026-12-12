-- ============================================================
-- HQ Gestion — Courrier confidentiel
-- Un courrier marqué confidentiel n'est lisible (objet, fiche, pièces
-- jointes) que par la Direction, l'administrateur, la personne qui l'a
-- enregistré et la personne à qui il est assigné. Pour les autres, sa
-- ligne reste visible dans les listes et le registre (numérotation
-- continue) avec l'objet masqué.
-- ============================================================

ALTER TABLE administrative_courrier
  ADD COLUMN IF NOT EXISTS confidentiel BOOLEAN NOT NULL DEFAULT FALSE;
