-- Circuit de validation des congés (US-CNG-05) : Manager (hiérarchique) puis
-- Gestionnaire RH (rôle ayant le droit de valider le module rh), avec
-- relance au bout de 72h, comme décrit dans le document de spécification.

INSERT INTO validation_circuits (module_code, entity_type, type_cle, niveau, mode, role_code, delai_relance_heures) VALUES
  ('rh', 'conge', NULL, 1, 'hierarchique', NULL, 72),
  ('rh', 'conge', NULL, 2, 'role', 'direction', 72)
ON CONFLICT DO NOTHING;
