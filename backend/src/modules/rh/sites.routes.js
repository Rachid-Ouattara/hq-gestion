import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission, requireAdmin } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query } from '../../db/pool.js';
import { siteSchema } from './rh.schemas.js';

const router = Router();

router.get(
  '/',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.is_active !== undefined) {
      params.push(req.query.is_active === 'true');
      where.push(`is_active = $${params.length}`);
    }
    const { rows } = await query(
      `SELECT * FROM rh_sites ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY nom ASC`,
      params
    );
    res.json(rows);
  })
);

router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = siteSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (nom, type et ville requis)');
    const s = parsed.data;
    const { rows } = await query(
      `INSERT INTO rh_sites (nom, type, ville, adresse, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [s.nom, s.type, s.ville, s.adresse || null, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'site', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = siteSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const s = parsed.data;
    const { rows } = await query(
      `UPDATE rh_sites SET
         nom = COALESCE($2, nom), type = COALESCE($3, type), ville = COALESCE($4, ville),
         adresse = COALESCE($5, adresse), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, s.nom, s.type, s.ville, s.adresse]
    );
    if (!rows[0]) throw notFound('Site introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'site', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.patch(
  '/:id/statut',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const active = Boolean(req.body?.is_active);
    const { rows } = await query(
      'UPDATE rh_sites SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING *',
      [req.params.id, active]
    );
    if (!rows[0]) throw notFound('Site introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'site', entityId: rows[0].id, details: { is_active: active }, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
