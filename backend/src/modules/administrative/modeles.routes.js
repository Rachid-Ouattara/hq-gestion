import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query } from '../../db/pool.js';
import { modeleLettreSchema } from './administrative.schemas.js';
import { CHAMPS_MODELE } from './lettre.js';

// Bibliothèque des modèles de lettres (courriers sortants).
const router = Router();

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT m.*, u.full_name AS created_by_nom,
              (SELECT count(*)::int FROM administrative_courrier c WHERE c.lettre_modele_id = m.id) AS nb_utilisations
         FROM administrative_modeles_lettres m
         LEFT JOIN users u ON u.id = m.created_by
        ${req.query.actifs === '1' ? 'WHERE m.actif = true' : ''}
        ORDER BY m.actif DESC, m.categorie NULLS LAST, m.nom`
    );
    res.json(rows);
  })
);

// Champs disponibles dans un modèle (aide à la rédaction).
router.get(
  '/champs',
  requirePermission('administrative', 'read'),
  asyncHandler(async (_req, res) => res.json(CHAMPS_MODELE))
);

router.post(
  '/',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = modeleLettreSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Nom et corps de la lettre requis');
    const m = parsed.data;
    const { rows } = await query(
      `INSERT INTO administrative_modeles_lettres (nom, categorie, objet, corps, created_by)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [m.nom, m.categorie || null, m.objet || null, m.corps, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'modele_lettre', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = modeleLettreSchema.partial().extend({}).safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const m = parsed.data;
    const actif = typeof req.body?.actif === 'boolean' ? req.body.actif : null;
    const { rows } = await query(
      `UPDATE administrative_modeles_lettres SET
         nom = COALESCE($2, nom), categorie = COALESCE($3, categorie), objet = COALESCE($4, objet),
         corps = COALESCE($5, corps), actif = COALESCE($6, actif), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, m.nom, m.categorie, m.objet, m.corps, actif]
    );
    if (!rows[0]) throw notFound('Modèle introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'modele_lettre', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
