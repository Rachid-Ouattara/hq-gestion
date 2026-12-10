import cron from 'node-cron';
import { withTransaction } from '../db/pool.js';
import { notifyRole, notifyUser } from '../lib/notifications.js';

/** Document arrivant à échéance dans 30 jours — rappel unique (déclenchement
 * exact à J-30, pas de colonne de suivi nécessaire). */
async function alertDocumentsEcheanceProche(client) {
  const { rows } = await client.query(
    `SELECT id, numero, titre FROM administrative_documents
      WHERE statut = 'actif' AND date_expiration = CURRENT_DATE + INTERVAL '30 days'`
  );
  for (const d of rows) {
    await notifyRole(client, {
      roleCode: 'secretaire',
      titre: 'Document arrivant à échéance',
      message: `Le document « ${d.titre} » (${d.numero}) arrive à échéance dans 30 jours.`,
      moduleCode: 'administrative',
      entityType: 'document',
      entityId: d.id,
      critique: true,
    });
  }
}

/** Document dont la date d'expiration est dépassée — bascule automatiquement
 * le statut à `expire` et notifie. */
async function expirerDocuments(client) {
  const { rows } = await client.query(
    `UPDATE administrative_documents SET statut = 'expire', updated_at = now()
      WHERE statut = 'actif' AND date_expiration < CURRENT_DATE
      RETURNING id, numero, titre`
  );
  for (const d of rows) {
    await notifyRole(client, {
      roleCode: 'secretaire',
      titre: 'Document expiré',
      message: `Le document « ${d.titre} » (${d.numero}) a dépassé sa date d'expiration.`,
      moduleCode: 'administrative',
      entityType: 'document',
      entityId: d.id,
      critique: true,
    });
  }
}

/** Courrier dont l'échéance de traitement arrive aujourd'hui et qui n'est ni
 * traité ni archivé — déclenchement exact à J, pas de colonne de suivi
 * nécessaire. Notifie l'assigné s'il y en a un, sinon le secrétariat. */
async function alertCourrierEcheance(client) {
  const { rows } = await client.query(
    `SELECT id, numero, objet, assigne_a, priorite FROM administrative_courrier
      WHERE date_echeance = CURRENT_DATE AND statut NOT IN ('traite', 'archive')`
  );
  for (const c of rows) {
    const payload = {
      titre: 'Échéance de courrier aujourd\'hui',
      message: `Le courrier « ${c.objet} » (${c.numero}) arrive à échéance de traitement aujourd'hui.`,
      moduleCode: 'administrative',
      entityType: 'courrier',
      entityId: c.id,
      critique: c.priorite === 'urgente',
    };
    if (c.assigne_a) {
      await notifyUser(client, { userId: c.assigne_a, ...payload });
    } else {
      await notifyRole(client, { roleCode: 'secretaire', ...payload });
    }
  }
}

async function runDailyChecks() {
  await withTransaction(alertDocumentsEcheanceProche);
  await withTransaction(expirerDocuments);
  await withTransaction(alertCourrierEcheance);
}

export function registerAdministrativeAlertsJob() {
  cron.schedule('45 7 * * *', () => {
    runDailyChecks().catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[jobs] échec alertes administratives quotidiennes', err.message);
    });
  });
}

export { runDailyChecks };
