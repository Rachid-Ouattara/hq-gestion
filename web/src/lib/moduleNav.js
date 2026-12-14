/**
 * Sous-navigation de chaque module, affichée dans le menu latéral (Sidebar).
 *
 * Source unique : les pages de module (…Layout.jsx) n'ont plus leurs propres
 * onglets. Les chemins sont relatifs au module (`/modules/<code>/<to>`) et
 * restent ceux d'avant — NotificationBell.jsx et notificationRoutes.js s'y
 * réfèrent, ils ne doivent pas changer.
 *
 * Un élément : { to, label, end? } ; un groupe : { label, children: [...] },
 * rendu comme un intertitre suivi de ses éléments. `activeAlso` liste des
 * segments de route (fiches détail partagées) qui rendent le groupe actif.
 *
 * Chaque module reçoit un contexte { user, can, aUneEquipe } pour appliquer
 * les mêmes règles d'affichage que les anciens onglets.
 */

const NAV = {
  administrative: () => [
    { to: '', label: 'Aperçu', end: true },
    {
      label: 'Courrier',
      activeAlso: ['courrier'],
      children: [
        { to: 'courrier-entrant', label: 'Entrant' },
        { to: 'courrier-sortant', label: 'Sortant' },
        { to: 'modeles-lettres', label: 'Modèles de lettres' },
      ],
    },
    { to: 'parapheur', label: 'Parapheur' },
    { to: 'archives', label: 'Classement & Archivage' },
    { to: 'documents', label: 'Documents administratifs' },
    { to: 'attestations', label: "Demandes d'attestation" },
    { to: 'agenda', label: 'Agenda & Rendez-vous' },
    { to: 'actions', label: 'Actions de réunion' },
    { to: 'notes', label: 'Notes & Mémos' },
  ],

  rh: ({ user, can, aUneEquipe }) => {
    if (['formateur', 'employe'].includes(user?.role)) {
      return [
        { to: 'mon-dossier', label: 'Mon dossier' },
        { to: 'conges', label: 'Mes congés' },
        { to: 'mes-courriers', label: 'Mes courriers' },
        { to: 'mes-notes', label: 'Mes notes de service' },
        { to: 'mes-actions', label: 'Mes actions' },
        { to: 'mes-attestations', label: 'Mes attestations' },
        { to: 'rapports-activite', label: "Mes rapports d'activité" },
      ];
    }
    return [
      { to: '', label: 'Aperçu', end: true },
      { to: 'organisation', label: 'Organisation' },
      {
        label: 'Personnel',
        children: [
          { to: 'employes', label: 'Employés' },
          ...(aUneEquipe ? [{ to: 'mon-equipe', label: 'Mon équipe' }] : []),
        ],
      },
      {
        label: 'Congés & présences',
        children: [
          { to: 'conges', label: 'Congés' },
          { to: 'presences', label: 'Présences' },
        ],
      },
      {
        label: 'Recrutement',
        children: [
          { to: 'recrutement', label: 'Postes' },
          { to: 'candidats', label: 'Candidats' },
        ],
      },
      ...(can('rh_paie', 'read') ? [{ to: 'paies', label: 'Paie & Rémunérations' }] : []),
      {
        label: 'Évaluations & Formation',
        children: [
          { to: 'evaluations', label: 'Évaluations' },
          { to: 'formations', label: 'Formation' },
        ],
      },
    ];
  },

  achats: () => [
    { to: '', label: 'Aperçu', end: true },
    { to: 'demandes', label: "Demandes d'achat" },
    { to: 'fournisseurs', label: 'Fournisseurs' },
    { to: 'bons', label: 'Bons de commande' },
    { to: 'receptions', label: 'Réceptions' },
    { to: 'paiements', label: 'Paiements' },
  ],

  stocks: () => [
    { to: '', label: 'Aperçu', end: true },
    { to: 'articles', label: 'Articles & Catégories' },
    { to: 'entrees', label: 'Entrées en stock' },
    { to: 'sorties', label: 'Sorties en stock' },
    { to: 'inventaires', label: 'Inventaires' },
    { to: 'alertes', label: 'Alertes de réapprovisionnement' },
  ],

  finance: () => [
    { to: '', label: 'Aperçu', end: true },
    { to: 'tresorerie', label: 'Trésorerie' },
    { to: 'recettes', label: 'Recettes & Prévisions' },
    { to: 'depenses', label: 'Dépenses' },
    { to: 'budgets', label: 'Budgets' },
    { to: 'tiers', label: 'Créances & Dettes' },
    { to: 'engagements', label: 'Engagements' },
    { to: 'comptabilite', label: 'Comptabilité générale' },
    { to: 'rapports', label: 'Rapports & Résultat' },
  ],

  commercial: () => [
    { to: '', label: 'Aperçu', end: true },
    { to: 'clients', label: 'Clients' },
    { to: 'devis', label: 'Pro forma' },
    { to: 'commandes', label: 'Commandes' },
    { to: 'factures', label: 'Facturation' },
    { to: 'encaissements', label: 'Suivi des encaissements' },
  ],

  formation: ({ user }) =>
    user?.role === 'formateur'
      ? [
          { to: 'seances', label: 'Mon planning' },
          { to: 'rapports', label: 'Mes rapports' },
        ]
      : [
          { to: '', label: 'Aperçu', end: true },
          { to: 'ecoles', label: 'Écoles partenaires' },
          { to: 'seances', label: 'Formateurs & Planning' },
        ],

  prospection: () => [
    { to: '', label: 'Aperçu', end: true },
    { to: 'campagnes', label: 'Campagnes' },
    { to: 'ecoles-cibles', label: 'Écoles ciblées' },
  ],

  logistique: () => [
    { to: '', label: 'Aperçu', end: true },
    { to: 'equipements', label: 'Équipements déployés' },
  ],

  rapports: ({ can }) =>
    [
      { to: 'cours', label: 'Cours', requires: 'formation' },
      { to: 'activite', label: 'Activité', requires: 'rh' },
      { to: 'visite', label: 'Visite', requires: 'prospection' },
    ].filter((t) => can(t.requires, 'read')),

  reporting: ({ user }) => [
    { to: '', label: 'Aperçu', end: true },
    ...(user?.role === 'admin' ? [{ to: 'journal-audit', label: "Journal d'audit" }] : []),
  ],
};

/**
 * Modules masqués dans le menu et le tableau de bord pour certains rôles,
 * bien que le rôle y ait un droit de lecture technique. Employés et
 * formateurs utilisent l'Administratif seulement à travers leur espace
 * libre-service RH (Mes courriers, notes, actions, attestations) : les
 * pages du secrétariat ne les concernent pas. Les routes restent
 * accessibles (fiche d'un courrier ou d'une note ouverte depuis cet
 * espace ou depuis une notification).
 */
const MASQUES_LIBRE_SERVICE = ['administrative'];

export function moduleVisible(code, user) {
  return !(['formateur', 'employe'].includes(user?.role) && MASQUES_LIBRE_SERVICE.includes(code));
}

/** Éléments de navigation d'un module (tableau vide s'il n'en a pas). */
export function moduleNavItems(code, ctx) {
  return NAV[code]?.(ctx) ?? [];
}

/** Chemin absolu d'un élément de navigation. */
export function moduleItemPath(code, item) {
  return item.to ? `/modules/${code}/${item.to}` : `/modules/${code}`;
}
