import { query } from '../../db/pool.js';

/** Rôles qui lisent tout courrier confidentiel. */
export const ROLES_CONFIDENTIEL = ['admin', 'direction'];

export const LIBELLE_MASQUE = 'Courrier confidentiel';

/** Vrai si l'utilisateur peut lire le contenu de ce courrier. `c.impute_a_moi`
 * (calculé par la requête appelante quand elle le peut) : le courrier lui a
 * été attribué dans le circuit d'imputation. */
export function peutLireCourrier(user, c) {
  if (!c?.confidentiel) return true;
  return ROLES_CONFIDENTIEL.includes(user.role_code) || c.created_by === user.id || c.assigne_a === user.id || c.impute_a_moi === true;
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
  return `(NOT ${alias}.confidentiel OR ${estPrivilegie} OR ${alias}.created_by = ${moi} OR ${alias}.assigne_a = ${moi}
           OR EXISTS (SELECT 1 FROM administrative_courrier_imputations i WHERE i.courrier_id = ${alias}.id AND i.a_user_id = ${moi}))`;
}

/** Expression SQL « le courrier est imputé à l'utilisateur » (pour remplir
 * `impute_a_moi` dans un SELECT). Ajoute son paramètre à `params`. */
export function sqlImputeAMoi(user, params, alias = 'c') {
  params.push(user.id);
  return `EXISTS (SELECT 1 FROM administrative_courrier_imputations i WHERE i.courrier_id = ${alias}.id AND i.a_user_id = $${params.length})`;
}

/** Vrai si le courrier `id` est lisible (ou n'existe pas : la route
 * appelante renverra elle-même son « introuvable »). */
export async function courrierLisible(user, id) {
  const { rows } = await query(
    `SELECT c.confidentiel, c.created_by, c.assigne_a,
            (EXISTS (SELECT 1 FROM administrative_courrier_imputations i WHERE i.courrier_id = c.id AND i.a_user_id = $2)
             OR EXISTS (SELECT 1 FROM administrative_parapheur_etapes e
                          JOIN administrative_parapheurs p ON p.id = e.parapheur_id
                         WHERE p.entity_type = 'courrier' AND p.entity_id = c.id AND e.user_id = $2)) AS impute_a_moi
       FROM administrative_courrier c WHERE c.id::text = $1`,
    [String(id), user.id]
  );
  return !rows[0] || peutLireCourrier(user, rows[0]);
}
