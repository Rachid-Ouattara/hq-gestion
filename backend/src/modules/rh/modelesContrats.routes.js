import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission, requireAdmin } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query } from '../../db/pool.js';
import { modeleContratSchema } from './rh.schemas.js';

const router = Router();

router.get(
  '/',
  requirePermission('rh', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query('SELECT * FROM rh_modeles_contrats ORDER BY type_contrat ASC');
    res.json(rows);
  })
);

router.patch(
  '/:type_contrat',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = modeleContratSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Corps du modèle requis');
    const { rows } = await query(
      'UPDATE rh_modeles_contrats SET corps = $2, updated_at = now() WHERE type_contrat = $1 RETURNING *',
      [req.params.type_contrat, parsed.data.corps]
    );
    if (!rows[0]) throw notFound('Modèle introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'modele_contrat', entityId: req.params.type_contrat, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
