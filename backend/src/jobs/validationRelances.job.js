import cron from 'node-cron';
import { withTransaction } from '../db/pool.js';
import { notifyRole, notifyUser } from '../lib/notifications.js';

/**
 * Relances des demandes de validation en attente depuis trop longtemps
 * (RG-GEN-03) : 1ʳᵉ relance au valideur courant, puis — si toujours sans
 * action — escalade au responsable du valideur (mode hiérarchique) ou
 * re-notification du rôle (mode par rôle). N'affecte que les validations
 * dont le circuit configuré prévoit un délai (`validation_circuits`) ; les
 * validations à un seul niveau sans circuit ne sont jamais concernées.
 */
export async function relancerValidationsEnRetard(client) {
  const { rows } = await client.query(`
    SELECT v.*, vc.delai_relance_heures
      FROM validations v
      JOIN LATERAL (
        SELECT * FROM validation_circuits vc
         WHERE vc.module_code = v.module_code AND vc.entity_type = v.entity_type
           AND (vc.type_cle = v.type_cle OR vc.type_cle IS NULL)
           AND vc.niveau = v.niveau_courant
         ORDER BY (vc.type_cle IS NULL) ASC
         LIMIT 1
      ) vc ON true
     WHERE v.status = 'submitted'
       AND v.nombre_relances < 2
       AND now() - COALESCE(
             v.derniere_relance_at,
             (SELECT MAX(e.decided_at) FROM validations_etapes e WHERE e.validation_id = v.id),
             v.requested_at
           ) > (vc.delai_relance_heures || ' hours')::interval
  `);

  for (const v of rows) {
    const titre = 'Relance — demande en attente';
    const message = `Une demande (${v.entity_type} ${v.entity_id}) attend votre décision depuis plus de ${v.delai_relance_heures}h.`;

    if (v.nombre_relances === 0) {
      if (v.valideur_employe_id) {
        const { rows: emp } = await client.query('SELECT user_id FROM rh_employes WHERE id = $1', [v.valideur_employe_id]);
        if (emp[0]?.user_id) {
          await notifyUser(client, { userId: emp[0].user_id, titre, message, moduleCode: v.module_code, entityType: v.entity_type, entityId: v.entity_id, critique: true });
        }
      } else if (v.valideur_role_code) {
        await notifyRole(client, { roleCode: v.valideur_role_code, titre, message, moduleCode: v.module_code, entityType: v.entity_type, entityId: v.entity_id, critique: true });
      }
    } else {
      const titreEscalade = 'Relance — demande bloquée chez votre subordonné';
      if (v.valideur_employe_id) {
        const { rows: emp } = await client.query('SELECT responsable_id FROM rh_employes WHERE id = $1', [v.valideur_employe_id]);
        if (emp[0]?.responsable_id) {
          const { rows: resp } = await client.query('SELECT user_id FROM rh_employes WHERE id = $1', [emp[0].responsable_id]);
          if (resp[0]?.user_id) {
            await notifyUser(client, { userId: resp[0].user_id, titre: titreEscalade, message, moduleCode: v.module_code, entityType: v.entity_type, entityId: v.entity_id, critique: true });
          }
        }
      } else if (v.valideur_role_code) {
        await notifyRole(client, { roleCode: v.valideur_role_code, titre, message, moduleCode: v.module_code, entityType: v.entity_type, entityId: v.entity_id, critique: true });
      }
    }

    await client.query(
      'UPDATE validations SET nombre_relances = nombre_relances + 1, derniere_relance_at = now() WHERE id = $1',
      [v.id]
    );
  }
}

export function registerValidationRelancesJob() {
  cron.schedule('0 8 * * *', () => {
    withTransaction((client) => relancerValidationsEnRetard(client)).catch((err) => {
      console.error('[validationRelances] échec', err);
    });
  });
}
