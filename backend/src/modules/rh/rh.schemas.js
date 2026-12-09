import { z } from 'zod';

const optionalText = z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().min(1).optional().nullable());
const optionalUuid = z.preprocess((v) => (v === '' ? undefined : v), z.string().uuid().optional().nullable());

export const ENFANT_SCHEMA = z.object({
  nom: z.string().trim().min(1),
  date_naissance: z.string().optional().nullable(),
});

// Champs qui influencent paie/droits (RG-GEN-01) : toute modification peut
// porter une date d'effet et, si future, n'est appliquée que par le job
// `rhEffectiveDated`. Les autres champs du schéma s'appliquent toujours
// immédiatement.
export const CHAMPS_DATE_EFFET = ['entite_id', 'site_id', 'poste_referentiel_id', 'categorie', 'echelon', 'salaire_base', 'situation_matrimoniale'];

export const employeSchema = z.object({
  nom: z.string().trim().min(2),
  prenom: z.string().trim().min(2),
  sexe: z.enum(['m', 'f']),
  date_naissance: z.string(),
  lieu_naissance: optionalText,
  nationalite: optionalText,
  type_piece_identite: z.enum(['cnib', 'passeport']).optional().nullable(),
  numero_piece_identite: optionalText,
  date_expiration_piece: z.string().optional().nullable(),
  telephone: optionalText,
  telephone2: optionalText,
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  adresse: optionalText,
  ville: optionalText,
  personne_urgence_nom: optionalText,
  personne_urgence_telephone: optionalText,
  situation_matrimoniale: z.enum(['celibataire', 'marie', 'divorce', 'veuf']).optional().nullable(),
  conjoint_nom: optionalText,
  enfants: z.array(ENFANT_SCHEMA).optional(),
  numero_cnss: optionalText,
  numero_ifu: optionalText,
  poste: optionalText,
  departement: optionalText,
  entite_id: z.string().uuid(),
  site_id: optionalUuid,
  poste_referentiel_id: optionalUuid,
  categorie: optionalText,
  echelon: optionalText,
  date_embauche: z.string().optional(),
  type_contrat: z.enum(['cdi', 'cdd', 'stage', 'consultant']),
  salaire_base: z.coerce.number().min(0).optional(),
  mode_paiement: z.enum(['virement', 'mobile_money', 'especes']).optional().nullable(),
  banque: optionalText,
  rib_ou_mobile: optionalText,
  diplomes: optionalText,
  langues: optionalText,
  competences: optionalText,
  responsable_id: z.string().uuid().optional().nullable(),
  date_effet: z.string().optional(),
});

export const congeSchema = z.object({
  employe_id: z.string().uuid(),
  type_absence_code: z.string().trim().min(1),
  date_debut: z.string(),
  date_fin: z.string(),
  demi_journee: z.enum(['matin', 'apres_midi']).optional().nullable(),
  motif: optionalText,
});

export const decisionSchema = z.object({
  decision: z.enum(['validated', 'rejected']),
  comment: optionalText,
});

export const ajustementSoldeSchema = z.object({
  ajustement: z.coerce.number(),
  motif: z.string().trim().min(3),
});

export const rappelCongeSchema = z.object({
  motif: z.string().trim().min(3),
});

export const typeAbsenceSchema = z.object({
  libelle: z.string().trim().min(2),
  decompte_solde: z.coerce.boolean(),
  impact_paie: z.enum(['maintien', 'retenue_prorata', 'selon_regles', 'aucun']),
  justificatif_requis: z.coerce.boolean(),
  is_active: z.coerce.boolean().optional(),
});

export const jourFerieSchema = z.object({
  date: z.string(),
  libelle: z.string().trim().min(2),
});

export const parametresCongesSchema = z.object({
  jours_acquis_par_mois: z.coerce.number().min(0),
  report_max_jours: z.coerce.number().min(0),
  anticipation_autorisee: z.coerce.boolean(),
  permission_exceptionnelle_jours_max: z.coerce.number().int().min(0),
  jours_repos_hebdo: z.array(z.coerce.number().int().min(0).max(6)),
});

export const paieSchema = z.object({
  employe_id: z.string().uuid(),
  periode: z.string().trim().regex(/^\d{4}-\d{2}$/, "Format attendu : AAAA-MM"),
  salaire_base: z.coerce.number().min(0).optional(),
  primes: z.coerce.number().min(0).optional(),
  deductions: z.coerce.number().min(0).optional(),
});

export const evaluationSchema = z.object({
  employe_id: z.string().uuid(),
  evaluateur_id: optionalUuid,
  periode: z.string().trim().min(1),
  score: z.coerce.number().min(0).max(20).optional().nullable(),
  points_forts: optionalText,
  axes_amelioration: optionalText,
  commentaires: optionalText,
});

export const formationSchema = z.object({
  titre: z.string().trim().min(2),
  organisme: optionalText,
  lieu: optionalText,
  date_debut: z.string(),
  date_fin: z.string(),
  cout: z.coerce.number().min(0).optional(),
});

export const participantSchema = z.object({
  employe_id: z.string().uuid(),
});

export const rapportActiviteSchema = z.object({
  employe_id: z.string().uuid().optional(),
  periode_debut: z.string(),
  periode_fin: z.string(),
  contenu: z.string().trim().min(2),
  difficultes: optionalText,
});

export const commentaireResponsableSchema = z.object({
  commentaire_responsable: optionalText,
});

export const posteSchema = z.object({
  titre: z.string().trim().min(2),
  departement: optionalText,
  type_contrat: z.enum(['cdi', 'cdd', 'stage', 'consultant']),
  description: optionalText,
  nombre_postes: z.coerce.number().int().min(1).optional(),
  avis_publie: z.coerce.boolean().optional(),
});

export const candidatSchema = z.object({
  poste_id: z.string().uuid(),
  nom: z.string().trim().min(2),
  prenom: z.string().trim().min(2),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  telephone: optionalText,
  source: optionalText,
  notes: optionalText,
});

export const entretienSchema = z.object({
  evaluateur_id: optionalUuid,
  date_entretien: z.string(),
  heure_debut: z.string().optional().nullable(),
  heure_fin: z.string().optional().nullable(),
  mode: z.enum(['presentiel', 'visio']).optional(),
  score: z.coerce.number().min(0).max(20).optional().nullable(),
  commentaire: optionalText,
  generer_meet: z.coerce.boolean().optional(),
});

export const entretienGroupeSchema = z.object({
  candidat_ids: z.array(z.string().uuid()).min(1),
  evaluateur_id: optionalUuid,
  date_entretien: z.string(),
  heure_debut: z.string().optional().nullable(),
  heure_fin: z.string().optional().nullable(),
  mode: z.enum(['presentiel', 'visio']).optional(),
  generer_meet: z.coerce.boolean().optional(),
});

export const candidaturePubliqueSchema = z.object({
  nom: z.string().trim().min(2),
  prenom: z.string().trim().min(2),
  email: z.string().trim().email(),
  telephone: optionalText,
});

export const embaucherSchema = z.object({
  matricule: z.string().trim().min(1),
  date_embauche: z.string().optional(),
  salaire_base: z.coerce.number().min(0).optional(),
});

export const contratSchema = z.object({
  type_contrat: z.enum(['cdi', 'cdd', 'stage', 'consultant']),
  poste: optionalText,
  site_id: optionalUuid,
  date_debut: z.string(),
  date_fin: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional().nullable()),
  motif: optionalText,
  salaire_base: z.coerce.number().min(0).optional(),
  notes: optionalText,
});

export const avenantSchema = z.object({
  type_modification: z.enum(['salaire', 'poste', 'duree', 'lieu']),
  nouvelle_valeur: z.string().trim().min(1),
  date_effet: z.string(),
  motif: optionalText,
});

export const modeleContratSchema = z.object({
  corps: z.string().trim().min(1),
});

export const parametresPointageSchema = z.object({
  heure_arrivee_attendue: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Format attendu : HH:MM').optional(),
  tolerance_minutes: z.coerce.number().int().min(0).optional(),
});

export const ipAutoriseeSchema = z.object({
  label: z.string().trim().min(1),
  ip_ou_cidr: z.string().trim().min(3),
});

export const pointageManuelSchema = z.object({
  employe_id: z.string().uuid(),
  date_jour: z.string(),
  heure_arrivee: optionalText,
  heure_depart: optionalText,
  notes: optionalText,
});

export const entiteSchema = z.object({
  nom: z.string().trim().min(2),
  type: z.enum(['direction', 'departement', 'service']),
  parent_id: optionalUuid,
  responsable_id: optionalUuid,
});

export const siteSchema = z.object({
  nom: z.string().trim().min(2),
  type: z.enum(['siege', 'agence', 'chantier', 'autre']),
  ville: z.string().trim().min(2),
  adresse: optionalText,
});

export const posteReferentielSchema = z.object({
  intitule: z.string().trim().min(2),
  categorie: optionalText,
  echelon: optionalText,
  fiche_poste: optionalText,
  entite_id: optionalUuid,
});

export const interimSchema = z.object({
  entite_id: z.string().uuid(),
  interimaire_id: z.string().uuid(),
  date_debut: z.string(),
  date_fin: z.string(),
});
