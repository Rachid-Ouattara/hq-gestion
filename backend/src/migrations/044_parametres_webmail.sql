-- ============================================================
-- HQ Gestion — Accès à la messagerie professionnelle depuis l'ERP
-- Rapport ERP du 17/11/2026, §1 « Intégration de la messagerie » :
-- adresse du webmail de l'entreprise (Gmail/Google Workspace, Outlook
-- Web, Roundcube de l'hébergeur…), ouverte depuis le module Courrier.
-- L'envoi des courriers validés reste fait par l'ERP lui-même (SMTP).
-- ============================================================

ALTER TABLE parametres_entreprise ADD COLUMN IF NOT EXISTS webmail_url TEXT;
