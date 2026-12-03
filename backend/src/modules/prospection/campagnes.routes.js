import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query } from '../../db/pool.js';
import { campagneSchema, budgetLigneSchema, prospectionDepenseSchema, PROSPECTION_BUDGET_CATEGORIES } from './prospection.schemas.js';

const router = Router();

router.get(
  '/',
  requirePermission('prospection', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.statut) {
      params.push(req.query.statut);
      where.push(`statut = $${params.length}`);
    }
    const { rows } = await query(
      `SELECT * FROM prospection_campagnes
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY date_debut DESC`,
      params
    );
    res.json(rows);
  })
);

router.get(
  '/:id',
  requirePermission('prospection', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query('SELECT * FROM prospection_campagnes WHERE id = $1', [req.params.id]);
    if (!rows[0]) throw notFound('Campagne introuvable');
    const { rows: groupes } = await query(
      `SELECT g.*, COUNT(DISTINCT m.employe_id) AS nb_membres, COUNT(DISTINCT e.id) AS nb_ecoles
         FROM prospection_groupes g
         LEFT JOIN prospection_groupes_membres m ON m.groupe_id = g.id
         LEFT JOIN prospection_ecoles_cibles e ON e.groupe_id = g.id
        WHERE g.campagne_id = $1
        GROUP BY g.id
        ORDER BY g.nom ASC`,
      [req.params.id]
    );
    res.json({ ...rows[0], groupes });
  })
);

router.post(
  '/',
  requirePermission('prospection', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = campagneSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (nom, année et dates requis)');
    const c = parsed.data;
    if (new Date(c.date_fin) < new Date(c.date_debut)) throw badRequest('La date de fin doit être postérieure à la date de début');
    const { rows } = await query(
      `INSERT INTO prospection_campagnes (nom, annee, date_debut, date_fin, created_by)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [c.nom, c.annee, c.date_debut, c.date_fin, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'prospection', entityType: 'campagne', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requirePermission('prospection', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = campagneSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const c = parsed.data;
    const { rows } = await query(
      `UPDATE prospection_campagnes SET
         nom = COALESCE($2, nom), annee = COALESCE($3, annee),
         date_debut = COALESCE($4, date_debut), date_fin = COALESCE($5, date_fin), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, c.nom, c.annee, c.date_debut, c.date_fin]
    );
    if (!rows[0]) throw notFound('Campagne introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'prospection', entityType: 'campagne', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.patch(
  '/:id/statut',
  requirePermission('prospection', 'update'),
  asyncHandler(async (req, res) => {
    const statut = req.body?.statut;
    if (!['active', 'cloturee'].includes(statut)) throw badRequest('Statut invalide');
    const { rows } = await query(
      `UPDATE prospection_campagnes SET statut = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id, statut]
    );
    if (!rows[0]) throw notFound('Campagne introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'prospection', entityType: 'campagne', entityId: rows[0].id, details: { statut }, ip: req.ip });
    res.json(rows[0]);
  })
);

// Budget de la mission (5.1) — une ligne par catégorie de dépense prévue.
router.get(
  '/:id/budget',
  requirePermission('prospection', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT * FROM prospection_budgets_lignes WHERE campagne_id = $1 ORDER BY categorie ASC`,
      [req.params.id]
    );
    res.json(rows);
  })
);

router.put(
  '/:id/budget/:categorie',
  requirePermission('prospection', 'update'),
  asyncHandler(async (req, res) => {
    if (!PROSPECTION_BUDGET_CATEGORIES.includes(req.params.categorie)) throw badRequest('Catégorie invalide');
    const parsed = budgetLigneSchema.safeParse({ categorie: req.params.categorie, montant_prevu: req.body?.montant_prevu });
    if (!parsed.success) throw badRequest('Montant prévu invalide');
    const { rows: campagneRows } = await query('SELECT id FROM prospection_campagnes WHERE id = $1', [req.params.id]);
    if (!campagneRows[0]) throw notFound('Campagne introuvable');
    const { rows } = await query(
      `INSERT INTO prospection_budgets_lignes (campagne_id, categorie, montant_prevu, created_by)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (campagne_id, categorie) DO UPDATE SET montant_prevu = EXCLUDED.montant_prevu, updated_at = now()
       RETURNING *`,
      [req.params.id, parsed.data.categorie, parsed.data.montant_prevu, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'prospection', entityType: 'budget_campagne', entityId: req.params.id, details: { categorie: parsed.data.categorie, montant_prevu: parsed.data.montant_prevu }, ip: req.ip });
    res.json(rows[0]);
  })
);

// Dépenses réelles de la mission, rattachées à une catégorie budgétaire.
router.get(
  '/:id/depenses',
  requirePermission('prospection', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT * FROM prospection_depenses WHERE campagne_id = $1 ORDER BY date_depense DESC, created_at DESC`,
      [req.params.id]
    );
    res.json(rows);
  })
);

router.post(
  '/:id/depenses',
  requirePermission('prospection', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = prospectionDepenseSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (catégorie, libellé et montant > 0 requis)');
    const { rows: campagneRows } = await query('SELECT id FROM prospection_campagnes WHERE id = $1', [req.params.id]);
    if (!campagneRows[0]) throw notFound('Campagne introuvable');
    const d = parsed.data;
    const { rows } = await query(
      `INSERT INTO prospection_depenses (campagne_id, categorie, libelle, montant, date_depense, created_by)
       VALUES ($1,$2,$3,$4,COALESCE($5, CURRENT_DATE),$6)
       RETURNING *`,
      [req.params.id, d.categorie, d.libelle, d.montant, d.date_depense || null, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'prospection', entityType: 'depense_campagne', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

// Récapitulatif financier (5.2) — budget initial / dépenses réelles / reste
// disponible / dépassement, par catégorie puis en totaux.
router.get(
  '/:id/recap',
  requirePermission('prospection', 'read'),
  asyncHandler(async (req, res) => {
    const { rows: campagneRows } = await query('SELECT id FROM prospection_campagnes WHERE id = $1', [req.params.id]);
    if (!campagneRows[0]) throw notFound('Campagne introuvable');

    const { rows } = await query(
      `SELECT cat.categorie,
              COALESCE(b.montant_prevu, 0) AS budget_prevu,
              COALESCE(d.total_depense, 0) AS depense_reelle
         FROM unnest($2::text[]) AS cat(categorie)
         LEFT JOIN prospection_budgets_lignes b ON b.campagne_id = $1 AND b.categorie = cat.categorie
         LEFT JOIN (
           SELECT categorie, SUM(montant) AS total_depense
             FROM prospection_depenses WHERE campagne_id = $1
            GROUP BY categorie
         ) d ON d.categorie = cat.categorie
        ORDER BY cat.categorie ASC`,
      [req.params.id, PROSPECTION_BUDGET_CATEGORIES]
    );

    const lignes = rows.map((r) => {
      const prevu = Number(r.budget_prevu);
      const reel = Number(r.depense_reelle);
      return {
        categorie: r.categorie,
        budget_prevu: prevu,
        depense_reelle: reel,
        reste_disponible: Math.max(0, prevu - reel),
        depassement: Math.max(0, reel - prevu),
      };
    });

    const totaux = lignes.reduce(
      (acc, l) => ({
        budget_prevu: acc.budget_prevu + l.budget_prevu,
        depense_reelle: acc.depense_reelle + l.depense_reelle,
        reste_disponible: acc.reste_disponible + l.reste_disponible,
        depassement: acc.depassement + l.depassement,
      }),
      { budget_prevu: 0, depense_reelle: 0, reste_disponible: 0, depassement: 0 }
    );

    res.json({ lignes, totaux });
  })
);

export default router;
