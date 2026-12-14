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

/** Nombre de jours de retard à partir duquel la Direction est aussi alertée. */
export const RETARD_ESCALADE_JOURS = 3;

/** Suivi des échéances de traitement du courrier non traité ni archivé :
 *  - la veille (J-1) : rappel ;
 *  - le jour J : alerte ;
 *  - après J : relance chaque jour tant que le courrier n'est pas traité,
 *    critique pour un courrier urgent ou à partir de 3 jours de retard ;
 *  - à J+3 : la Direction est prévenue une fois (escalade).
 * Destinataire : la personne assignée, sinon le secrétariat. Le calcul se
 * fait sur la date du jour : pas de colonne de suivi nécessaire. */
async function alertCourrierEcheance(client) {
  const { rows } = await client.query(
    `SELECT c.id, c.numero, c.assigne_a, c.priorite, (CURRENT_DATE - c.date_echeance) AS retard,
            -- Courrier confidentiel non assigné : le secrétariat est relancé sans voir l'objet.
            CASE WHEN c.confidentiel AND c.assigne_a IS NULL THEN 'Courrier confidentiel' ELSE c.objet END AS objet,
            u.full_name AS assigne_a_nom
       FROM administrative_courrier c
       LEFT JOIN users u ON u.id = c.assigne_a
      WHERE c.date_echeance IS NOT NULL
        AND c.date_echeance <= CURRENT_DATE + 1
        AND c.statut NOT IN ('traite', 'archive')`
  );
  for (const c of rows) {
    const retard = Number(c.retard);
    const base = { moduleCode: 'administrative', entityType: 'courrier', entityId: c.id };
    let payload;
    if (retard === -1) {
      payload = { ...base, titre: 'Échéance de courrier demain', message: `Le courrier « ${c.objet} » (${c.numero}) arrive à échéance de traitement demain.`, critique: false };
    } else if (retard === 0) {
      payload = { ...base, titre: "Échéance de courrier aujourd'hui", message: `Le courrier « ${c.objet} » (${c.numero}) arrive à échéance de traitement aujourd'hui.`, critique: c.priorite === 'urgente' };
    } else {
      payload = {
        ...base,
        titre: 'Courrier en retard',
        message: `Relance : le courrier « ${c.objet} » (${c.numero}) n'est pas traité, ${retard} jour${retard > 1 ? 's' : ''} après son échéance.`,
        critique: c.priorite === 'urgente' || retard >= RETARD_ESCALADE_JOURS,
      };
    }
    if (c.assigne_a) {
      await notifyUser(client, { userId: c.assigne_a, ...payload });
    } else {
      await notifyRole(client, { roleCode: 'secretaire', ...payload });
    }
    if (retard === RETARD_ESCALADE_JOURS) {
      await notifyRole(client, {
        ...base,
        roleCode: 'direction',
        titre: 'Courrier en retard (escalade)',
        message: `Le courrier « ${c.objet} » (${c.numero}) a ${retard} jours de retard de traitement${c.assigne_a_nom ? ` (assigné à ${c.assigne_a_nom})` : ' et n’est assigné à personne'}.`,
        critique: true,
      });
    }
  }
}

/** Actions de réunion non terminées : rappel la veille de l'échéance, puis
 * relance chaque jour de retard (critique à partir de 3 jours). */
async function alertActionsReunion(client) {
  const { rows } = await client.query(
    `SELECT ac.id, ac.agenda_id, ac.libelle, ac.responsable_id, a.titre, (CURRENT_DATE - ac.echeance) AS retard
       FROM administrative_reunion_actions ac JOIN administrative_agenda a ON a.id = ac.agenda_id
      WHERE ac.statut IN ('a_faire', 'en_cours') AND ac.echeance IS NOT NULL AND ac.echeance <= CURRENT_DATE + 1`
  );
  for (const ac of rows) {
    const retard = Number(ac.retard);
    if (retard === 0) continue; // le jour J : le rappel de la veille suffit
    await notifyUser(client, {
      userId: ac.responsable_id,
      titre: retard < 0 ? 'Action de réunion à rendre demain' : 'Action de réunion en retard',
      message: `${ac.titre} : ${ac.libelle}${retard > 0 ? ` — ${retard} jour${retard > 1 ? 's' : ''} de retard` : ''}`,
      moduleCode: 'administrative',
      entityType: 'reunion',
      entityId: ac.agenda_id,
      critique: retard >= RETARD_ESCALADE_JOURS,
    });
  }
}

/** Archivage : prêts de dossiers en retard (relance quotidienne à
 * l'emprunteur, secrétariat prévenu à partir de 3 jours), et dossiers
 * dont la durée de conservation vient d'échoir (alerte unique au
 * secrétariat ; la Direction exécutera le sort final). */
async function alertArchives(client) {
  const { rows: prets } = await client.query(
    `SELECT p.emprunteur_id, a.id, a.code, a.libelle, (CURRENT_DATE - p.date_retour_prevue) AS retard, u.full_name AS emprunteur
       FROM administrative_archives_prets p
       JOIN administrative_archives a ON a.id = p.archive_id
       JOIN users u ON u.id = p.emprunteur_id
      WHERE p.date_retour IS NULL AND p.date_retour_prevue < CURRENT_DATE`
  );
  for (const p of prets) {
    const retard = Number(p.retard);
    const base = { moduleCode: 'administrative', entityType: 'archive', entityId: p.id };
    await notifyUser(client, {
      ...base, userId: p.emprunteur_id, titre: 'Dossier d’archive à rendre',
      message: `${p.code} — ${p.libelle} : retour attendu depuis ${retard} jour${retard > 1 ? 's' : ''}.`,
      critique: retard >= RETARD_ESCALADE_JOURS,
    });
    if (retard === RETARD_ESCALADE_JOURS) {
      await notifyRole(client, {
        ...base, roleCode: 'secretaire', titre: 'Prêt d’archive en retard',
        message: `${p.code} — ${p.libelle}, emprunté par ${p.emprunteur}, n'est pas revenu (${retard} jours de retard).`,
      });
    }
  }

  const { rows: echus } = await client.query(
    `UPDATE administrative_archives SET dua_alerte_le = CURRENT_DATE
      WHERE statut = 'clos' AND duree_conservation_ans IS NOT NULL AND dua_alerte_le IS NULL
        AND (date_cloture + make_interval(years => duree_conservation_ans))::date <= CURRENT_DATE
      RETURNING id, code, libelle, sort_final`
  );
  const SORT = { destruction: 'à détruire', versement: 'à verser aux archives historiques', conservation: 'à conserver définitivement' };
  for (const a of echus) {
    await notifyRole(client, {
      roleCode: 'secretaire', titre: 'Durée de conservation échue',
      message: `${a.code} — ${a.libelle} : ${SORT[a.sort_final] || 'sort final à définir'}.`,
      moduleCode: 'administrative', entityType: 'archive', entityId: a.id,
    });
  }
}

async function runDailyChecks() {
  await withTransaction(alertArchives);
  await withTransaction(alertDocumentsEcheanceProche);
  await withTransaction(expirerDocuments);
  await withTransaction(alertCourrierEcheance);
  await withTransaction(alertActionsReunion);
}

/** Rappels de rendez-vous aux participants (et à l'organisateur) : une
 * fois ~24 h avant le début, une fois ~1 h avant. Exécuté toutes les
 * 15 minutes ; l'horodatage d'envoi empêche toute répétition. */
async function rappelsAgenda(client) {
  const vagues = [
    { colonne: 'rappel_veille_le', fenetre: "a.date_debut > now() + interval '2 hours' AND a.date_debut <= now() + interval '24 hours'", titre: 'Rappel : rendez-vous demain' },
    { colonne: 'rappel_heure_le', fenetre: "a.date_debut > now() AND a.date_debut <= now() + interval '1 hour'", titre: 'Rappel : rendez-vous dans moins d’une heure' },
  ];
  for (const v of vagues) {
    const { rows } = await client.query(
      `UPDATE administrative_agenda a SET ${v.colonne} = now()
        WHERE a.statut = 'planifie' AND a.${v.colonne} IS NULL AND ${v.fenetre}
        RETURNING a.id, a.titre, a.date_debut, a.lieu, a.created_by,
                  (SELECT nom FROM administrative_salles s WHERE s.id = a.salle_id) AS salle`
    );
    for (const a of rows) {
      const { rows: part } = await client.query('SELECT user_id FROM administrative_agenda_participants WHERE agenda_id = $1', [a.id]);
      const destinataires = new Set([...part.map((p) => p.user_id), a.created_by].filter(Boolean));
      const quand = new Date(a.date_debut).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
      const ou = a.salle || a.lieu;
      for (const userId of destinataires) {
        await notifyUser(client, {
          userId, titre: v.titre, message: `« ${a.titre} » — ${quand}${ou ? `, ${ou}` : ''}`,
          moduleCode: 'administrative', entityType: 'reunion', entityId: a.id,
        });
      }
    }
  }
}

export function registerAdministrativeAlertsJob() {
  cron.schedule('45 7 * * *', () => {
    runDailyChecks().catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[jobs] échec alertes administratives quotidiennes', err.message);
    });
  });
  cron.schedule('*/15 * * * *', () => {
    withTransaction(rappelsAgenda).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[jobs] échec rappels agenda', err.message);
    });
  });
}

export { runDailyChecks, rappelsAgenda };
