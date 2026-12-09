export const EMPLOYE_STATUT = {
  pre_embauche: { label: 'Pré-embauche', className: 'bg-purple-50 text-purple-700' },
  actif: { label: 'Actif', className: 'bg-emerald-50 text-emerald-700' },
  suspendu: { label: 'Suspendu', className: 'bg-hq-orange/15 text-hq-orange-dark' },
  conge_longue_duree: { label: 'En congé longue durée', className: 'bg-hq-blue-light text-hq-blue' },
  sorti: { label: 'Sorti', className: 'bg-slate-100 text-slate-500' },
};

export const SEXE_LABEL = { m: 'Masculin', f: 'Féminin' };

export const AVENANT_TYPE_LABEL = {
  salaire: 'Salaire',
  poste: 'Poste',
  duree: 'Durée (date de fin)',
  lieu: 'Lieu (site)',
};

export const PERIODE_ESSAI_STATUT = {
  en_cours: { label: "Période d'essai en cours", className: 'bg-hq-blue-light text-hq-blue' },
  confirmee: { label: "Période d'essai confirmée", className: 'bg-emerald-50 text-emerald-700' },
  rompue: { label: "Période d'essai rompue", className: 'bg-red-50 text-red-600' },
};

export const TYPE_PIECE_LABEL = { cnib: 'CNIB', passeport: 'Passeport' };

export const SITUATION_MATRIMONIALE_LABEL = {
  celibataire: 'Célibataire',
  marie: 'Marié(e)',
  divorce: 'Divorcé(e)',
  veuf: 'Veuf(ve)',
};

export const MODE_PAIEMENT_LABEL = {
  virement: 'Virement bancaire',
  mobile_money: 'Mobile Money',
  especes: 'Espèces',
};

export const DOCUMENT_EMPLOYE_CATEGORIES = [
  { value: 'identite', label: "Pièce d'identité" },
  { value: 'diplome', label: 'Diplôme' },
  { value: 'contrat_signe', label: 'Contrat signé' },
  { value: 'rib', label: 'RIB / Mobile Money' },
];

export const TYPE_CONTRAT_LABEL = {
  cdi: 'CDI',
  cdd: 'CDD',
  stage: 'Stage',
  consultant: 'Consultant',
};

export const CONGE_STATUT = {
  brouillon: { label: 'Brouillon', className: 'bg-slate-100 text-slate-500' },
  soumise: { label: 'Soumise', className: 'bg-hq-orange/15 text-hq-orange-dark' },
  validee: { label: 'Validée', className: 'bg-emerald-50 text-emerald-700' },
  rejetee: { label: 'Rejetée', className: 'bg-red-50 text-red-600' },
  annulee: { label: 'Annulée', className: 'bg-slate-100 text-slate-500' },
  annulation_demandee: { label: "Annulation demandée", className: 'bg-purple-50 text-purple-700' },
};

export const TYPE_CONGE_LABEL = {
  conge_annuel: 'Congé annuel',
  permission_exceptionnelle: 'Permission exceptionnelle',
  conge_maladie: 'Congé maladie',
  conge_maternite: 'Congé maternité',
  absence_non_remuneree: 'Absence non rémunérée',
  mission_formation: 'Mission / formation',
  absence_non_justifiee: 'Absence non justifiée',
  autre: 'Autre',
};

export const PAIE_STATUT = {
  brouillon: { label: 'Brouillon', className: 'bg-slate-100 text-slate-500' },
  payee: { label: 'Payée', className: 'bg-emerald-50 text-emerald-700' },
};

export const EVALUATION_STATUT = {
  brouillon: { label: 'Brouillon', className: 'bg-slate-100 text-slate-500' },
  finalisee: { label: 'Finalisée', className: 'bg-emerald-50 text-emerald-700' },
};

export const FORMATION_STATUT = {
  planifiee: { label: 'Planifiée', className: 'bg-hq-blue-light text-hq-blue' },
  en_cours: { label: 'En cours', className: 'bg-hq-orange/15 text-hq-orange-dark' },
  terminee: { label: 'Terminée', className: 'bg-emerald-50 text-emerald-700' },
  annulee: { label: 'Annulée', className: 'bg-red-50 text-red-600' },
};

export const CONTRAT_STATUT = {
  actif: { label: 'Actif', className: 'bg-emerald-50 text-emerald-700' },
  expire: { label: 'Expiré', className: 'bg-red-50 text-red-600' },
  resilie: { label: 'Résilié', className: 'bg-slate-100 text-slate-500' },
  renouvele: { label: 'Renouvelé', className: 'bg-hq-blue-light text-hq-blue' },
};

export const RAPPORT_ACTIVITE_STATUT = {
  brouillon: { label: 'Brouillon', className: 'bg-slate-100 text-slate-500' },
  soumis: { label: 'Soumis', className: 'bg-hq-orange/15 text-hq-orange-dark' },
  valide: { label: 'Validé', className: 'bg-emerald-50 text-emerald-700' },
  rejete: { label: 'Rejeté', className: 'bg-red-50 text-red-600' },
};

export const POSTE_STATUT = {
  ouvert: { label: 'Ouvert', className: 'bg-hq-blue-light text-hq-blue' },
  pourvu: { label: 'Pourvu', className: 'bg-emerald-50 text-emerald-700' },
  annule: { label: 'Annulé', className: 'bg-slate-100 text-slate-500' },
};

export const CANDIDAT_STATUT = {
  recu: { label: 'Reçu', className: 'bg-slate-100 text-slate-500' },
  preselection: { label: 'Présélection', className: 'bg-hq-blue-light text-hq-blue' },
  entretien: { label: 'Entretien', className: 'bg-hq-orange/15 text-hq-orange-dark' },
  offre: { label: 'Offre', className: 'bg-purple-50 text-purple-700' },
  embauche: { label: 'Embauché', className: 'bg-emerald-50 text-emerald-700' },
  refuse: { label: 'Refusé', className: 'bg-red-50 text-red-600' },
};

export const ENTRETIEN_STATUT = {
  planifie: { label: 'Planifié', className: 'bg-hq-blue-light text-hq-blue' },
  realise: { label: 'Réalisé', className: 'bg-emerald-50 text-emerald-700' },
  annule: { label: 'Annulé', className: 'bg-red-50 text-red-600' },
};

export const POINTAGE_STATUT = {
  present: { label: 'À l\'heure', className: 'bg-emerald-50 text-emerald-700' },
  retard: { label: 'Retard', className: 'bg-hq-orange/15 text-hq-orange-dark' },
};

export const POINTAGE_SOURCE_LABEL = {
  logiciel: 'Badgeuse logicielle',
  manuel: 'Correction manuelle',
  appareil: 'Pointeuse biométrique',
};

export const ENTITE_TYPE_LABEL = {
  direction: 'Direction',
  departement: 'Département',
  service: 'Service',
};

export const SITE_TYPE_LABEL = {
  siege: 'Siège',
  agence: 'Agence',
  chantier: 'Chantier',
  autre: 'Autre',
};

export const PARTICIPATION_STATUT = {
  inscrit: { label: 'Inscrit', className: 'bg-hq-blue-light text-hq-blue' },
  present: { label: 'Présent', className: 'bg-emerald-50 text-emerald-700' },
  absent: { label: 'Absent', className: 'bg-red-50 text-red-600' },
  certifie: { label: 'Certifié', className: 'bg-hq-orange/15 text-hq-orange-dark' },
};
