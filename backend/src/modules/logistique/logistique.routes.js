import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query } from '../../db/pool.js';

const router = Router();

const ETATS = ['fonctionnel', 'en_panne', 'en_reparation', 'hors_service'];

// Vue consolidée des équipements déployés, toutes écoles partenaires
// confondues — réutilise formation_equipements (aucune duplication de
// donnée), filtrable par pays/école/état pour un suivi logistique
// transverse que le module Formation (organisé par école) n'offre pas.
router.get(
  '/equipements',
  requirePermission('logistique', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.pays) {
      params.push(req.query.pays);
      where.push(`ec.pays = $${params.length}`);
    }
    if (req.query.ecole_id) {
      params.push(req.query.ecole_id);
      where.push(`ec.id = $${params.length}`);
    }
    if (req.query.etat) {
      params.push(req.query.etat);
      where.push(`eq.etat = $${params.length}`);
    }
    const { rows } = await query(
      `SELECT eq.*, s.nom AS salle_nom, ec.id AS ecole_id, ec.nom AS ecole_nom, ec.pays, ec.ville
         FROM formation_equipements eq
         JOIN formation_salles s ON s.id = eq.salle_id
         JOIN formation_ecoles ec ON ec.id = s.ecole_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ec.pays ASC, ec.nom ASC, s.nom ASC, eq.type_equipement ASC`,
      params
    );
    res.json(rows);
  })
);

// Répartition par pays — alimente l'aperçu du module (compte par état,
// par pays, sans tout recharger côté client).
router.get(
  '/equipements/stats',
  requirePermission('logistique', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows: parPays } = await query(
      `SELECT ec.pays, count(*)::int AS n
         FROM formation_equipements eq
         JOIN formation_salles s ON s.id = eq.salle_id
         JOIN formation_ecoles ec ON ec.id = s.ecole_id
        GROUP BY ec.pays ORDER BY ec.pays ASC`
    );
    const { rows: parEtat } = await query(
      `SELECT etat, count(*)::int AS n FROM formation_equipements GROUP BY etat`
    );
    res.json({ par_pays: parPays, par_etat: parEtat });
  })
);

router.get(
  '/equipements/:id',
  requirePermission('logistique', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT eq.*, s.nom AS salle_nom, ec.id AS ecole_id, ec.nom AS ecole_nom, ec.pays, ec.ville
         FROM formation_equipements eq
         JOIN formation_salles s ON s.id = eq.salle_id
         JOIN formation_ecoles ec ON ec.id = s.ecole_id
        WHERE eq.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Équipement introuvable');

    const { rows: historique } = await query(
      `SELECT c.id, c.panne_constatee, c.solution, c.statut AS constat_statut,
              v.date_visite, v.statut AS visite_statut, e.nom AS technicien_nom, e.prenom AS technicien_prenom
         FROM formation_maintenance_constats c
         JOIN formation_maintenance_visites v ON v.id = c.visite_id
         LEFT JOIN rh_employes e ON e.id = v.technicien_id
        WHERE c.equipement_id = $1
        ORDER BY v.date_visite DESC`,
      [req.params.id]
    );

    res.json({ ...rows[0], historique_maintenance: historique });
  })
);

// Mise à jour de l'état (traçabilité du cycle de vie) — action logistique
// dédiée, dupliquée volontairement de la mise à jour générique de
// formation_equipements (module Formation) pour rester accessible sans le
// droit Formation, à un rôle en charge uniquement de la logistique.
router.patch(
  '/equipements/:id/etat',
  requirePermission('logistique', 'update'),
  asyncHandler(async (req, res) => {
    const etat = req.body?.etat;
    if (!ETATS.includes(etat)) throw badRequest('État invalide');
    const { rows } = await query(
      `UPDATE formation_equipements SET etat = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id, etat]
    );
    if (!rows[0]) throw notFound('Équipement introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'logistique', entityType: 'equipement', entityId: rows[0].id, details: { etat }, ip: req.ip });
    res.json(rows[0]);
  })
);

// Pays distincts connus (écoles partenaires) — alimente les filtres.
router.get(
  '/pays',
  requirePermission('logistique', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query('SELECT DISTINCT pays FROM formation_ecoles ORDER BY pays ASC');
    res.json(rows.map((r) => r.pays));
  })
);

export default router;
