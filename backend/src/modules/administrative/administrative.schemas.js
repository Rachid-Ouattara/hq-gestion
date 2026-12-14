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
  duree_conservation_ans: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().min(0).max(100).optional().nullable()),
  sort_final: z.preprocess((v) => (v === '' ? null : v), z.enum(['destruction', 'versement', 'conservation']).optional().nullable()),
});

export const pretArchiveSchema = z.object({
  emprunteur_id: z.string().uuid(),
  motif: z.string().trim().max(300).optional().nullable(),
  date_retour_prevue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export const sortFinalSchema = z.object({ pv_reference: z.string().trim().min(2).max(120) });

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

const CONSIGNE = z.enum(['suite_a_donner', 'avis', 'signature', 'information', 'classement']);
// Une cible : une personne OU un service (dont le responsable reçoit l'attribution).
const imputationCible = z
  .object({ user_id: z.string().uuid().optional(), entite_id: z.string().uuid().optional() })
  .refine((c) => Boolean(c.user_id) !== Boolean(c.entite_id));

export const courrierImputationSchema = z
  .object({
    principal: imputationCible.optional().nullable(),
    copies: z.array(imputationCible).optional(),
    consigne: CONSIGNE,
    consigne_copies: CONSIGNE.optional(),
    instructions: optionalText,
    echeance: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('').transform(() => null)),
  })
  .refine((d) => d.principal || (d.copies && d.copies.length > 0));

export const modeleLettreSchema = z.object({
  nom: z.string().trim().min(2),
  categorie: optionalText,
  objet: optionalText,
  corps: z.string().trim().min(10),
});

const optionalUuid = z.preprocess((v) => (v === '' ? null : v), z.string().uuid().nullable().optional());
export const lettreSchema = z.object({
  corps: z.string().optional().nullable(),
  objet: z.string().trim().min(2).optional(),
  modele_id: optionalUuid,
  representation_id: optionalUuid,
  signataire_id: optionalUuid,
  signataire_titre: z.string().trim().max(120).optional().nullable(),
  lieu: z.string().trim().max(80).optional().nullable(),
  v_ref: z.string().trim().max(80).optional().nullable(),
});

const dateIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const compteRenduSchema = z.object({ compte_rendu: z.string().max(50000) });
export const actionReunionSchema = z.object({
  libelle: z.string().trim().min(3),
  responsable_id: z.string().uuid(),
  echeance: dateIso.optional().nullable().or(z.literal('').transform(() => null)),
});
export const actionReunionMajSchema = z.object({
  statut: z.enum(['a_faire', 'en_cours', 'faite', 'abandonnee']).optional(),
  commentaire: z.string().trim().max(2000).optional(),
  libelle: z.string().trim().min(3).optional(),
  responsable_id: z.string().uuid().optional(),
  echeance: dateIso.nullable().optional(),
});

export const attestationDemandeSchema = z
  .object({
    type: z.enum(['travail', 'salaire', 'presence', 'autre']),
    motif: z.string().trim().max(500).optional().nullable(),
    employe_id: z.string().uuid().optional(),
  })
  .refine((d) => d.type !== 'autre' || (d.motif && d.motif.length >= 3));
export const attestationDelivranceSchema = z.object({
  signataire_id: z.string().uuid(),
  signataire_titre: z.string().trim().min(2).max(120),
  lieu: z.string().trim().max(80).optional().nullable(),
});
export const attestationRejetSchema = z.object({ commentaire: z.string().trim().min(3).max(1000) });

export const imputationTraitementSchema = z.object({
  compte_rendu: z.string().trim().min(3),
});

export const courrierEnvoiSchema = z.object({
  destinataire: z.string().trim().email('Adresse e-mail invalide'),
  message: optionalText,
});

export const courrierValidationDecisionSchema = z.object({
  decision: z.enum(['validee', 'rejetee']),
  commentaire: optionalText,
});

const uuidOuVide = z.preprocess((v) => (v === '' ? null : v), z.string().uuid().optional().nullable());
export const documentSchema = z.object({
  // Code d'un type de administrative_types_documents (vérifié en base).
  type_document: z.string().trim().min(1).max(40),
  titre: z.string().trim().min(2),
  description: optionalText,
  date_document: z.string().optional(),
  date_expiration: z.string().optional().nullable(),
  archive_id: z.string().uuid().optional().nullable(),
  employe_id: uuidOuVide,
  client_id: uuidOuVide,
  fournisseur_id: uuidOuVide,
});
export const typeDocumentSchema = z.object({
  libelle: z.string().trim().min(2).max(60),
  ordre: z.coerce.number().int().min(0).max(10000).optional(),
});
export const documentVersionSchema = z.object({
  date_document: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('').transform(() => null)),
  date_expiration: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('').transform(() => null)),
  commentaire: z.string().trim().max(500).optional().nullable(),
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
  salle_id: z.preprocess((v) => (v === '' ? null : v), z.string().uuid().optional().nullable()),
});

export const salleSchema = z.object({
  nom: z.string().trim().min(2).max(80),
  capacite: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().positive().max(10000).optional()),
  equipements: z.string().trim().max(300).optional().nullable(),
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

// Parapheur : visas (facultatifs, dans l'ordre) puis une signature finale.
export const parapheurSchema = z.object({
  entity_type: z.enum(['courrier', 'note']),
  entity_id: z.string().uuid(),
  viseurs: z.array(z.string().uuid()).max(8).default([]),
  signataire_id: z.string().uuid(),
  message: z.string().trim().max(1000).optional().nullable(),
});
export const parapheurDecisionSchema = z.object({
  decision: z.enum(['approuve', 'rejete']),
  commentaire: z.string().trim().max(1000).optional().nullable(),
});
export const parapheurAnnulationSchema = z.object({ motif: z.string().trim().min(3).max(1000) });
