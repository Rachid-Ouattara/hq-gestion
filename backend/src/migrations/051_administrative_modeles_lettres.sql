-- ============================================================
-- HQ Gestion — Modèles de lettres et rédaction des courriers sortants
-- Un courrier sortant peut être rédigé dans l'ERP à partir d'un modèle :
-- les champs {{...}} sont remplis automatiquement, le texte reste
-- modifiable, puis la lettre est produite en PDF (en-tête de la
-- représentation choisie, références, destinataire, objet, signature)
-- et peut être jointe au courrier pour l'envoi par e-mail.
-- ============================================================

CREATE TABLE IF NOT EXISTS administrative_modeles_lettres (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nom        TEXT NOT NULL,
  categorie  TEXT,
  objet      TEXT,
  corps      TEXT NOT NULL,
  actif      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE administrative_courrier
  ADD COLUMN IF NOT EXISTS lettre_corps             TEXT,
  ADD COLUMN IF NOT EXISTS lettre_modele_id         UUID REFERENCES administrative_modeles_lettres(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lettre_representation_id UUID REFERENCES parametres_representations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lettre_signataire_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lettre_signataire_titre  TEXT,
  ADD COLUMN IF NOT EXISTS lettre_lieu              TEXT,
  ADD COLUMN IF NOT EXISTS lettre_v_ref             TEXT;

-- Modèles de départ (modifiables ou désactivables ensuite).
INSERT INTO administrative_modeles_lettres (nom, categorie, objet, corps)
SELECT * FROM (VALUES
  ('Accusé de réception', 'Courant',
   'Accusé de réception de votre courrier',
   E'Madame, Monsieur,\n\nNous accusons bonne réception de votre courrier {{reference_origine}} du {{date_origine}} relatif à : {{objet_origine}}.\n\nVotre demande est en cours d''examen par nos services ; nous ne manquerons pas de revenir vers vous dans les meilleurs délais.\n\nNous vous prions d''agréer, Madame, Monsieur, l''expression de nos salutations distinguées.'),
  ('Réponse favorable', 'Partenariats',
   'Suite favorable à votre demande',
   E'Madame, Monsieur,\n\nPar courrier {{reference_origine}} du {{date_origine}}, vous avez bien voulu nous solliciter au sujet de : {{objet_origine}}.\n\nNous avons le plaisir de vous informer que {{entreprise}} réserve une suite favorable à votre demande. Nos équipes prendront contact avec vous afin d''en convenir des modalités pratiques.\n\nNous vous prions d''agréer, Madame, Monsieur, l''expression de notre considération distinguée.'),
  ('Réponse défavorable', 'Courant',
   'Réponse à votre demande',
   E'Madame, Monsieur,\n\nNous avons bien reçu votre courrier {{reference_origine}} du {{date_origine}} relatif à : {{objet_origine}}, et vous remercions de l''intérêt porté à {{entreprise}}.\n\nAprès examen, nous regrettons de ne pouvoir y donner une suite favorable pour le moment. Nous conservons néanmoins votre demande et ne manquerons pas de vous recontacter si la situation venait à évoluer.\n\nNous vous prions d''agréer, Madame, Monsieur, l''expression de nos salutations distinguées.'),
  ('Lettre de relance', 'Recouvrement',
   'Relance',
   E'Madame, Monsieur,\n\nSauf erreur ou omission de notre part, nous restons dans l''attente d''un retour de votre part concernant : {{objet}}.\n\nNous vous serions reconnaissants de bien vouloir nous faire part de votre position dans les meilleurs délais.\n\nDans l''attente, nous vous prions d''agréer, Madame, Monsieur, l''expression de nos salutations distinguées.')
) AS m(nom, categorie, objet, corps)
WHERE NOT EXISTS (SELECT 1 FROM administrative_modeles_lettres);
