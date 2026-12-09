import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query } from '../../db/pool.js';
import { posteReferentielSchema } from './rh.schemas.js';

const router = Router();

const SELECT_BASE = `
  SELECT p.*, e.nom AS entite_nom
    FROM rh_postes_referentiel p
    LEFT JOIN rh_entites e ON e.id = p.entite_id
`;

router.get(
  '/',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.entite_id) {
      params.push(req.query.entite_id);
      where.push(`p.entite_id = $${params.length}`);
    }
    if (req.query.is_active !== undefined) {
      params.push(req.query.is_active === 'true');
      where.push(`p.is_active = $${params.length}`);
    }
    const { rows } = await query(
      `${SELECT_BASE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.intitule ASC`,
      params
    );
    res.json(rows);
  })
);

router.post(
  '/',
  requirePermission('rh', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = posteReferentielSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Champs invalides (intitulé requis)");
    const p = parsed.data;
    if (p.entite_id) {
      const { rows: entiteRows } = await query('SELECT id FROM rh_entites WHERE id = $1', [p.entite_id]);
      if (!entiteRows[0]) throw badRequest('Entité introuvable');
    }
    const { rows } = await query(
      `INSERT INTO rh_postes_referentiel (intitule, categorie, echelon, fiche_poste, entite_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [p.intitule, p.categorie || null, p.echelon || null, p.fiche_poste || null, p.entite_id || null, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'poste_referentiel', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = posteReferentielSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const p = parsed.data;
    const { rows } = await query(
      `UPDATE rh_postes_referentiel SET
         intitule = COALESCE($2, intitule), categorie = COALESCE($3, categorie),
         echelon = COALESCE($4, echelon), fiche_poste = COALESCE($5, fiche_poste),
         entite_id = COALESCE($6, entite_id), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, p.intitule, p.categorie, p.echelon, p.fiche_poste, p.entite_id]
    );
    if (!rows[0]) throw notFound('Poste introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'poste_referentiel', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.patch(
  '/:id/statut',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const active = Boolean(req.body?.is_active);
    const { rows } = await query(
      'UPDATE rh_postes_referentiel SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING *',
      [req.params.id, active]
    );
    if (!rows[0]) throw notFound('Poste introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'poste_referentiel', entityId: rows[0].id, details: { is_active: active }, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
