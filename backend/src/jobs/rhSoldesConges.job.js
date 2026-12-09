import cron from 'node-cron';
import { withTransaction } from '../db/pool.js';

function estDernierJourDuMois(date) {
  const lendemain = new Date(date);
  lendemain.setDate(lendemain.getDate() + 1);
  return lendemain.getMonth() !== date.getMonth();
}

// RG-CNG-02 — acquisition mensuelle automatique pour les employés actifs,
// un seul crédit par mois (garde-fou `dernier_mois_acquis`). Exclut les
// employés en absence non rémunérée validée couvrant tout le mois.
async function accumulerMensuellement(client) {
  const aujourdhui = new Date();
  const moisCourant = aujourdhui.toISOString().slice(0, 7);
  const annee = aujourdhui.getFullYear();
  const premierJourMois = `${moisCourant}-01`;
  const dernierJourMois = aujourdhui.toISOString().slice(0, 10);

  const { rows: parametres } = await client.query('SELECT * FROM rh_parametres_conges WHERE id = 1');
  const jours_acquis_par_mois = parametres[0].jours_acquis_par_mois;

  const { rows: employes } = await client.query(
    `SELECT e.id FROM rh_employes e
      WHERE e.statut = 'actif' AND e.date_embauche <= $1
        AND NOT EXISTS (
          SELECT 1 FROM rh_conges c JOIN rh_types_absence t ON t.code = c.type_absence_code
           WHERE c.employe_id = e.id AND c.statut = 'validee' AND t.decompte_solde = false
             AND t.code = 'absence_non_remuneree' AND c.date_debut <= $2 AND c.date_fin >= $3
        )`,
    [dernierJourMois, premierJourMois, dernierJourMois]
  );

  for (const e of employes) {
    await client.query(
      `INSERT INTO rh_soldes_conges (employe_id, annee) VALUES ($1,$2) ON CONFLICT (employe_id, annee) DO NOTHING`,
      [e.id, annee]
    );
    await client.query(
      `UPDATE rh_soldes_conges SET acquis = acquis + $3, dernier_mois_acquis = $2, updated_at = now()
        WHERE employe_id = $1 AND annee = $4 AND COALESCE(dernier_mois_acquis, '') != $2`,
      [e.id, moisCourant, jours_acquis_par_mois, annee]
    );
  }
}

// RG-CNG-01 — clôture de l'année précédente et report plafonné.
async function clorerAnneePrecedente(client) {
  const anneePrecedente = new Date().getFullYear() - 1;
  const anneeCourante = anneePrecedente + 1;
  const { rows: parametres } = await client.query('SELECT report_max_jours FROM rh_parametres_conges WHERE id = 1');
  const report_max_jours = parametres[0].report_max_jours;

  const { rows: soldes } = await client.query('SELECT * FROM rh_soldes_conges WHERE annee = $1', [anneePrecedente]);
  for (const s of soldes) {
    const restant = Number(s.acquis) + Number(s.report_annee_precedente) + Number(s.ajustement) - Number(s.pris);
    const report = Math.max(0, Math.min(restant, Number(report_max_jours)));
    await client.query(
      `INSERT INTO rh_soldes_conges (employe_id, annee, report_annee_precedente)
       VALUES ($1,$2,$3) ON CONFLICT (employe_id, annee) DO NOTHING`,
      [s.employe_id, anneeCourante, report]
    );
  }
}

export function registerRhSoldesCongesJob() {
  cron.schedule('30 0 * * *', () => {
    const aujourdhui = new Date();
    withTransaction(async (client) => {
      if (estDernierJourDuMois(aujourdhui)) await accumulerMensuellement(client);
      if (aujourdhui.getMonth() === 0 && aujourdhui.getDate() === 1) await clorerAnneePrecedente(client);
    }).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[jobs] échec acquisition des soldes de congés', err.message);
    });
  });
}

export { accumulerMensuellement, clorerAnneePrecedente };
