import cron from 'node-cron';
import { withTransaction } from '../db/pool.js';
import { appliquerAvenant } from '../modules/rh/contrats.routes.js';

// Liste fermée des champs pouvant porter une date d'effet (RG-GEN-01) —
// whitelist volontaire : le nom de colonne interpolé dans l'UPDATE ne doit
// jamais provenir d'une valeur non contrôlée.
const COLONNES_AUTORISEES = new Set(['entite_id', 'site_id', 'poste_referentiel_id', 'categorie', 'echelon', 'salaire_base', 'situation_matrimoniale']);

/** Applique les changements de fiche employé dont la date d'effet est
 * atteinte (créés par `PATCH /rh/employes/:id` avec une date future). */
async function appliquerChangementsEffectifs(client) {
  const { rows } = await client.query(
    `SELECT * FROM rh_employes_historique WHERE applique = false AND date_effet <= CURRENT_DATE`
  );
  for (const h of rows) {
    if (!COLONNES_AUTORISEES.has(h.champ)) continue; // défense en profondeur
    await client.query(`UPDATE rh_employes SET ${h.champ} = $2, updated_at = now() WHERE id = $1`, [h.employe_id, h.nouvelle_valeur]);
    if (h.champ === 'poste_referentiel_id' && h.nouvelle_valeur) {
      const { rows: posteRows } = await client.query('SELECT intitule FROM rh_postes_referentiel WHERE id = $1', [h.nouvelle_valeur]);
      if (posteRows[0]) await client.query('UPDATE rh_employes SET poste = $2 WHERE id = $1', [h.employe_id, posteRows[0].intitule]);
    }
    await client.query('UPDATE rh_employes_historique SET applique = true WHERE id = $1', [h.id]);
  }
}

/** Applique les avenants de contrat dont la date d'effet est atteinte. */
async function appliquerAvenantsEffectifs(client) {
  const { rows } = await client.query(
    `SELECT * FROM rh_contrats_avenants WHERE applique = false AND date_effet <= CURRENT_DATE`
  );
  for (const a of rows) {
    await appliquerAvenant(client, a);
    await client.query('UPDATE rh_contrats_avenants SET applique = true WHERE id = $1', [a.id]);
  }
}

export function registerRhEffectiveDatedJob() {
  cron.schedule('10 0 * * *', () => {
    withTransaction(appliquerChangementsEffectifs).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[jobs] échec application des changements à date d\'effet', err.message);
    });
    withTransaction(appliquerAvenantsEffectifs).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[jobs] échec application des avenants à date d\'effet', err.message);
    });
  });
}

export { appliquerChangementsEffectifs, appliquerAvenantsEffectifs };
