import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { registerMovement } from '../stocks/stocks.service.js';
import { setTraceContext } from './trace.js';

const router = Router();

const optionalText = z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().min(1).optional().nullable());
const deploiementSchema = z.object({
  article_id: z.string().uuid(),
  salle_id: z.string().uuid(),
  type_equipement: z.enum(['pc', 'kit_robotique', 'drone', 'tv_interactive', 'climatiseur', 'reseau', 'autre']),
  designation: optionalText,
  numero_serie: optionalText,
  date_installation: optionalText,
  date_acquisition: optionalText,
  notes: optionalText,
});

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
      `SELECT eq.*, s.nom AS salle_nom, ec.id AS ecole_id, ec.nom AS ecole_nom, ec.code AS ecole_code, ec.pays, ec.ville,
              a.reference AS article_reference, a.designation AS article_designation
         FROM formation_equipements eq
         JOIN formation_salles s ON s.id = eq.salle_id
         JOIN formation_ecoles ec ON ec.id = s.ecole_id
         LEFT JOIN stocks_articles a ON a.id = eq.article_id
        WHERE eq.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Équipement introuvable');

    // Cycle de vie : sortie de stock d'origine + mouvements (installation,
    // transferts, changements d'état), du plus ancien au plus récent.
    const { rows: mouvements } = await query(
      `SELECT m.id, m.type, m.etat_avant, m.etat_apres, m.commentaire, m.created_at, u.full_name AS user_nom,
              sa.nom AS salle_avant_nom, ea.nom AS ecole_avant_nom,
              sp.nom AS salle_apres_nom, ep.nom AS ecole_apres_nom
         FROM logistique_mouvements m
         LEFT JOIN users u ON u.id = m.user_id
         LEFT JOIN formation_salles sa ON sa.id = m.salle_avant_id
         LEFT JOIN formation_ecoles ea ON ea.id = sa.ecole_id
         LEFT JOIN formation_salles sp ON sp.id = m.salle_apres_id
         LEFT JOIN formation_ecoles ep ON ep.id = sp.ecole_id
        WHERE m.equipement_id = $1
        ORDER BY m.created_at ASC, m.id ASC`,
      [req.params.id]
    );
    const { rows: sortieStock } = await query(
      `SELECT sm.numero, sm.created_at, sm.motif
         FROM stocks_mouvements sm
        WHERE sm.source_type = 'equipement' AND sm.source_id = $1
        ORDER BY sm.created_at ASC LIMIT 1`,
      [req.params.id]
    );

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

    res.json({ ...rows[0], historique_maintenance: historique, mouvements, sortie_stock: sortieStock[0] || null });
  })
);

// Salles des écoles partenaires (cible d'un déploiement ou d'un transfert).
router.get(
  '/salles',
  requirePermission('logistique', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query(
      `SELECT s.id, s.nom, ec.id AS ecole_id, ec.nom AS ecole_nom, ec.code AS ecole_code, ec.pays
         FROM formation_salles s
         JOIN formation_ecoles ec ON ec.id = s.ecole_id
        WHERE ec.statut_partenariat = 'actif'
        ORDER BY ec.pays, ec.nom, s.nom`
    );
    res.json(rows);
  })
);

// Articles de stock disponibles pour un déploiement (sans exiger le droit
// de lecture du module Stocks à un rôle chargé uniquement de la logistique).
router.get(
  '/articles-disponibles',
  requirePermission('logistique', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query(
      `SELECT id, reference, designation, quantite_stock
         FROM stocks_articles
        WHERE is_active = true AND quantite_stock >= 1
        ORDER BY designation`
    );
    res.json(rows);
  })
);

// Déploiement depuis le stock : sortie d'une unité de l'article et création
// de l'équipement dans la salle cible, dans une seule transaction — c'est ce
// qui relie l'équipement déployé à son entrée en stock (traçabilité §7.2).
router.post(
  '/equipements/deployer',
  requirePermission('logistique', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = deploiementSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (article, salle et type requis)');
    const d = parsed.data;

    const equipement = await withTransaction(async (client) => {
      const { rows: art } = await client.query('SELECT id, reference, designation FROM stocks_articles WHERE id = $1', [d.article_id]);
      if (!art[0]) throw badRequest('Article de stock introuvable');
      const { rows: salle } = await client.query('SELECT id FROM formation_salles WHERE id = $1', [d.salle_id]);
      if (!salle[0]) throw badRequest('Salle introuvable');

      await setTraceContext(client, { userId: req.user.id, commentaire: `Sortie de stock (${art[0].reference || art[0].designation})` });
      const { rows } = await client.query(
        `INSERT INTO formation_equipements (salle_id, type_equipement, designation, numero_serie, date_installation, notes, article_id, date_acquisition)
         VALUES ($1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6,$7,$8)
         RETURNING *`,
        [d.salle_id, d.type_equipement, d.designation || art[0].designation, d.numero_serie || null,
          d.date_installation || null, d.notes || null, d.article_id, d.date_acquisition || null]
      );
      await registerMovement(client, {
        articleId: d.article_id,
        type: 'sortie',
        quantite: 1,
        motif: 'Déploiement en école partenaire',
        sourceType: 'equipement',
        sourceId: rows[0].id,
        userId: req.user.id,
      });
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'logistique', entityType: 'equipement', entityId: equipement.id, details: { article_id: d.article_id }, ip: req.ip });
    res.status(201).json(equipement);
  })
);

// Transfert vers une autre salle (même école ou autre école partenaire).
router.post(
  '/equipements/:id/transferer',
  requirePermission('logistique', 'update'),
  asyncHandler(async (req, res) => {
    const salleId = req.body?.salle_id;
    if (!salleId) throw badRequest('Salle de destination requise');
    const equipement = await withTransaction(async (client) => {
      const { rows: salle } = await client.query('SELECT id FROM formation_salles WHERE id = $1', [salleId]);
      if (!salle[0]) throw badRequest('Salle introuvable');
      await setTraceContext(client, { userId: req.user.id, commentaire: req.body?.commentaire });
      const { rows } = await client.query(
        `UPDATE formation_equipements SET salle_id = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [req.params.id, salleId]
      );
      if (!rows[0]) throw notFound('Équipement introuvable');
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'logistique', entityType: 'equipement', entityId: equipement.id, details: { salle_id: salleId }, ip: req.ip });
    res.json(equipement);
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
    const equipement = await withTransaction(async (client) => {
      await setTraceContext(client, { userId: req.user.id, commentaire: req.body?.commentaire });
      const { rows } = await client.query(
        `UPDATE formation_equipements SET etat = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [req.params.id, etat]
      );
      if (!rows[0]) throw notFound('Équipement introuvable');
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'logistique', entityType: 'equipement', entityId: equipement.id, details: { etat }, ip: req.ip });
    res.json(equipement);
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
