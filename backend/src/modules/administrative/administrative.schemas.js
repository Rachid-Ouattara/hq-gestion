import { z } from 'zod';

const optionalText = z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().min(1).optional().nullable());

export const archiveSchema = z.object({
  code: z.string().trim().min(2),
  libelle: z.string().trim().min(2),
  type_support: z.enum(['physique', 'numerique']).optional(),
  emplacement: optionalText,
  responsable_id: z.string().uuid().optional().nullable(),
  observations: optionalText,
  parent_id: z.string().uuid().optional().nullable(),
  client_id: z.string().uuid().optional().nullable(),
});

export const courrierSchema = z.object({
  sens: z.enum(['entrant', 'sortant']),
  objet: z.string().trim().min(2),
  correspondant: z.string().trim().min(2),
  date_courrier: z.string().optional(),
  mode_transmission: optionalText,
  observations: optionalText,
  priorite: z.enum(['normale', 'urgente']).optional(),
  date_echeance: z.string().optional().nullable(),
  assigne_a: z.string().uuid().optional().nullable(),
  client_id: z.string().uuid().optional().nullable(),
  confidentiel: z.boolean().optional(),
});

export const courrierAssignationSchema = z.object({
  assigne_a: z.string().uuid().nullable(),
});

export const courrierEnvoiSchema = z.object({
  destinataire: z.string().trim().email('Adresse e-mail invalide'),
  message: optionalText,
});

export const courrierValidationDecisionSchema = z.object({
  decision: z.enum(['validee', 'rejetee']),
  commentaire: optionalText,
});

export const documentSchema = z.object({
  type_document: z.enum(['contrat', 'certificat', 'proces_verbal', 'attestation', 'autre']),
  titre: z.string().trim().min(2),
  description: optionalText,
  date_document: z.string().optional(),
  date_expiration: z.string().optional().nullable(),
  archive_id: z.string().uuid().optional().nullable(),
});

export const agendaSchema = z.object({
  titre: z.string().trim().min(2),
  description: optionalText,
  date_debut: z.string(),
  date_fin: z.string(),
  lieu: optionalText,
  participants: optionalText,
  participant_ids: z.array(z.string().uuid()).optional(),
  generer_meet: z.coerce.boolean().optional(),
});

export const noteSchema = z.object({
  objet: z.string().trim().min(2),
  contenu: z.string().trim().min(2),
  destinataires: optionalText,
  date_note: z.string().optional(),
  tout_le_personnel: z.boolean().optional(),
  cibles: z.object({
    users: z.array(z.string().uuid()).optional(),
    services: z.array(z.string().uuid()).optional(),
    roles: z.array(z.string()).optional(),
  }).optional(),
});
