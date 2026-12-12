import { query } from '../../db/pool.js';

/** Rôles qui lisent tout courrier confidentiel. */
export const ROLES_CONFIDENTIEL = ['admin', 'direction'];

export const LIBELLE_MASQUE = 'Courrier confidentiel';

/** Vrai si l'utilisateur peut lire le contenu de ce courrier. */
export function peutLireCourrier(user, c) {
  if (!c?.confidentiel) return true;
  return ROLES_CONFIDENTIEL.includes(user.role_code) || c.created_by === user.id || c.assigne_a === user.id;
}

/** Masque les champs sensibles d'une ligne de courrier illisible pour
 * l'utilisateur (la ligne reste visible : numéro, date, sens, statut). */
export function masquerCourrier(user, c) {
  if (peutLireCourrier(user, c)) return { ...c, acces_restreint: false };
  return {
    ...c,
    objet: LIBELLE_MASQUE,
    observations: null,
    client_id: null,
    client_nom: null,
    client_email: null,
    reponse_a_objet: null,
    validation_commentaire: null,
    acces_restreint: true,
  };
}

/**
 * Condition SQL « ce courrier est lisible par l'utilisateur », à combiner
 * dans un WHERE (alias de table `alias`). Ajoute ses paramètres à `params`.
 */
export function sqlCourrierLisible(user, params, alias = 'c') {
  params.push(ROLES_CONFIDENTIEL.includes(user.role_code));
  const estPrivilegie = `$${params.length}`;
  params.push(user.id);
  const moi = `$${params.length}`;
  return `(NOT ${alias}.confidentiel OR ${estPrivilegie} OR ${alias}.created_by = ${moi} OR ${alias}.assigne_a = ${moi})`;
}

/** Vrai si le courrier `id` est lisible (ou n'existe pas : la route
 * appelante renverra elle-même son « introuvable »). */
export async function courrierLisible(user, id) {
  const { rows } = await query(
    'SELECT confidentiel, created_by, assigne_a FROM administrative_courrier WHERE id::text = $1',
    [String(id)]
  );
  return !rows[0] || peutLireCourrier(user, rows[0]);
}
