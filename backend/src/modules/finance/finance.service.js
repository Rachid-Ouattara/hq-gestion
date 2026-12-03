import { badRequest, notFound } from '../../lib/http.js';
import { query } from '../../db/pool.js';

/**
 * Ajuste le solde d'un compte Finance et retourne le nouveau solde.
 * Exige un client de transaction existant (ne retombe jamais sur le pool
 * global) afin de composer dans la transaction de l'appelant (recette,
 * dépense, ou encaissement Commercial lié à un compte).
 */
export async function adjustCompteSolde(client, { compteId, delta }) {
  const { rows } = await client.query('SELECT * FROM finance_comptes WHERE id = $1 FOR UPDATE', [compteId]);
  if (!rows[0]) throw notFound('Compte introuvable');
  if (!rows[0].is_active) throw badRequest('Ce compte est inactif');

  const next = Number(rows[0].solde) + Number(delta);
  await client.query('UPDATE finance_comptes SET solde = $2, updated_at = now() WHERE id = $1', [compteId, next]);
  return next;
}

/**
 * Mouvements (recettes/dépenses/encaissements commercial) sur les comptes de
 * trésorerie pour une période donnée — partagée entre la vue globale
 * (`/tresorerie/mouvements`) et la vue par compte (`/comptes/:id/mouvements`).
 * `compteId` restreint les trois branches de l'UNION au compte demandé.
 */
export async function getMouvements({ from, to, compteId = null }) {
  const params = [from, to];
  let filtre = '';
  if (compteId) {
    params.push(compteId);
    filtre = `AND compte_id = $${params.length}`;
  }
  const { rows } = await query(
    `SELECT r.id, r.date_recette AS date_mouvement, 'encaissement' AS type, r.montant, r.source AS libelle, r.compte_id
       FROM finance_recettes r JOIN finance_comptes c ON c.id = r.compte_id
      WHERE c.is_active = true AND c.type_tresorerie IS NOT NULL AND r.date_recette BETWEEN $1 AND $2 ${filtre.replace('compte_id', 'r.compte_id')}
     UNION ALL
     SELECT d.id, d.date_depense AS date_mouvement, 'decaissement' AS type, d.montant, d.libelle, d.compte_id
       FROM finance_depenses d JOIN finance_comptes c ON c.id = d.compte_id
      WHERE c.is_active = true AND c.type_tresorerie IS NOT NULL AND d.date_depense BETWEEN $1 AND $2 ${filtre.replace('compte_id', 'd.compte_id')}
     UNION ALL
     SELECT e.id, e.date_encaissement AS date_mouvement, 'encaissement' AS type, e.montant, 'Encaissement facture ' || f.numero AS libelle, e.compte_id
       FROM commercial_encaissements e
       JOIN finance_comptes c ON c.id = e.compte_id
       JOIN commercial_factures f ON f.id = e.facture_id
      WHERE c.is_active = true AND c.type_tresorerie IS NOT NULL AND e.date_encaissement BETWEEN $1 AND $2 ${filtre.replace('compte_id', 'e.compte_id')}
      ORDER BY date_mouvement ASC`,
    params
  );
  return rows;
}
