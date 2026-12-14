import { Router } from 'express';
import { asyncHandler, forbidden } from '../../lib/http.js';
import { hasPermission, requirePermission } from '../../middleware/rbac.js';
import { query } from '../../db/pool.js';

const router = Router();

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (_req, res) => {
    const [{ rows: courriers }, { rows: rdv }, { rows: dossiers }, { rows: documents }, { rows: retard }] = await Promise.all([
      query("SELECT count(*)::int AS n FROM administrative_courrier WHERE statut IN ('nouveau','en_traitement')"),
      query("SELECT count(*)::int AS n FROM administrative_agenda WHERE statut = 'planifie' AND date_debut >= now()"),
      query("SELECT count(*)::int AS n FROM administrative_archives WHERE statut = 'ouvert'"),
      query("SELECT count(*)::int AS n FROM administrative_documents WHERE statut = 'actif'"),
      query("SELECT count(*)::int AS n FROM administrative_courrier WHERE date_echeance < CURRENT_DATE AND statut IN ('nouveau','en_traitement')"),
    ]);
    res.json({
      courriers_a_traiter: courriers[0].n,
      courriers_en_retard: retard[0].n,
      rendez_vous_a_venir: rdv[0].n,
      dossiers_ouverts: dossiers[0].n,
      documents_actifs: documents[0].n,
    });
  })
);

// Indicateurs de pilotage du courrier : délais de traitement, retards par
// personne et par service, volumes mensuels, parapheur. Chiffres agrégés,
// réservés au secrétariat et à la Direction.
const EN_COURS = "c.statut IN ('nouveau', 'en_traitement')";

router.get(
  '/courrier',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    if (!(await hasPermission(req, 'administrative', 'update')) && !(await hasPermission(req, 'administrative', 'validate'))) {
      throw forbidden('Indicateurs réservés au secrétariat et à la Direction');
    }
    const mois = [3, 6, 12, 24].includes(Number(req.query.mois)) ? Number(req.query.mois) : 12;
    const debut = `date_trunc('month', CURRENT_DATE) - make_interval(months => ${mois - 1})`;
    const JOURS = 'EXTRACT(epoch FROM (c.traite_le - c.created_at)) / 86400.0';

    const [delai, retard, volumes, parapheur] = await Promise.all([
      // Courriers entrants terminés sur la période.
      query(
        `SELECT count(*)::int AS nb_traites,
                round(avg(${JOURS})::numeric, 1)::float AS moyen_jours,
                round((percentile_cont(0.5) WITHIN GROUP (ORDER BY ${JOURS}))::numeric, 1)::float AS median_jours,
                count(*) FILTER (WHERE c.date_echeance IS NOT NULL)::int AS nb_avec_echeance,
                count(*) FILTER (WHERE c.date_echeance IS NOT NULL AND c.traite_le::date <= c.date_echeance)::int AS nb_dans_les_delais
           FROM administrative_courrier c
          WHERE c.sens = 'entrant' AND c.traite_le IS NOT NULL AND c.traite_le >= ${debut}`
      ),
      // Courriers en retard, rattachés à leur responsable : destinataire
      // principal de la dernière attribution non traitée, sinon la personne
      // assignée ; service = entité RH de cette personne.
      query(
        `WITH en_retard AS (
           SELECT c.id, CURRENT_DATE - c.date_echeance AS jours,
                  COALESCE(
                    (SELECT i.a_user_id FROM administrative_courrier_imputations i
                      WHERE i.courrier_id = c.id AND i.role = 'principal' AND i.statut <> 'traitee'
                      ORDER BY i.created_at DESC LIMIT 1),
                    c.assigne_a) AS user_id
             FROM administrative_courrier c
            WHERE ${EN_COURS} AND c.date_echeance < CURRENT_DATE
         )
         SELECT r.user_id, u.full_name AS nom, emp.entite_id, ent.nom AS service,
                count(*)::int AS n, max(r.jours)::int AS plus_ancien_jours
           FROM en_retard r
           LEFT JOIN users u ON u.id = r.user_id
           LEFT JOIN LATERAL (SELECT e.entite_id FROM rh_employes e WHERE e.user_id = r.user_id
                               ORDER BY (e.statut = 'termine'), e.created_at DESC LIMIT 1) emp ON true
           LEFT JOIN rh_entites ent ON ent.id = emp.entite_id
          GROUP BY r.user_id, u.full_name, emp.entite_id, ent.nom
          ORDER BY n DESC, plus_ancien_jours DESC`
      ),
      query(
        `SELECT to_char(m.mois, 'YYYY-MM-DD') AS mois,
                (SELECT count(*) FROM administrative_courrier c WHERE c.sens = 'entrant' AND date_trunc('month', c.created_at) = m.mois)::int AS entrants,
                (SELECT count(*) FROM administrative_courrier c WHERE c.sens = 'sortant' AND date_trunc('month', c.created_at) = m.mois)::int AS sortants,
                (SELECT round(avg(${JOURS})::numeric, 1)::float FROM administrative_courrier c
                  WHERE c.sens = 'entrant' AND date_trunc('month', c.traite_le) = m.mois) AS delai_moyen
           FROM generate_series(${debut}, date_trunc('month', CURRENT_DATE), interval '1 month') AS m(mois)
          ORDER BY m.mois`
      ),
      query(
        `SELECT count(*) FILTER (WHERE p.statut = 'en_cours')::int AS en_attente,
                count(*) FILTER (WHERE p.statut = 'signe' AND p.termine_le >= ${debut})::int AS signes,
                round((avg(EXTRACT(epoch FROM (p.termine_le - p.created_at)) / 86400.0)
                  FILTER (WHERE p.statut = 'signe' AND p.termine_le >= ${debut}))::numeric, 1)::float AS delai_signature_jours
           FROM administrative_parapheurs p`
      ),
    ]);

    const d = delai.rows[0];
    const lignes = retard.rows;
    const services = new Map();
    for (const l of lignes) {
      const cle = l.entite_id || (l.user_id ? 'sans_service' : 'non_attribue');
      const libelle = l.service || (l.user_id ? 'Sans service' : 'Non attribué');
      const s = services.get(cle) || { entite_id: l.entite_id, service: libelle, n: 0, plus_ancien_jours: 0 };
      s.n += l.n;
      s.plus_ancien_jours = Math.max(s.plus_ancien_jours, l.plus_ancien_jours);
      services.set(cle, s);
    }

    res.json({
      periode_mois: mois,
      delai: {
        nb_traites: d.nb_traites,
        moyen_jours: d.moyen_jours,
        median_jours: d.median_jours,
        nb_avec_echeance: d.nb_avec_echeance,
        dans_les_delais_pct: d.nb_avec_echeance ? Math.round((100 * d.nb_dans_les_delais) / d.nb_avec_echeance) : null,
      },
      en_retard_total: lignes.reduce((t, l) => t + l.n, 0),
      retards_par_personne: lignes.filter((l) => l.user_id).map(({ user_id, nom, service, n, plus_ancien_jours }) => ({ user_id, nom, service, n, plus_ancien_jours })),
      non_attribues: lignes.filter((l) => !l.user_id).reduce((t, l) => t + l.n, 0),
      retards_par_service: [...services.values()].sort((a, b) => b.n - a.n),
      volume_par_mois: volumes.rows,
      parapheur: parapheur.rows[0],
    });
  })
);

export default router;
