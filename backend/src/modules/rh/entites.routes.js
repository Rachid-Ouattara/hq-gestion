import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission, requireAdmin } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { entiteSchema } from './rh.schemas.js';

const router = Router();

const PARENT_TYPE_ATTENDU = { direction: null, departement: 'direction', service: 'departement' };

async function validateHierarchie(type, parentId) {
  const parentAttendu = PARENT_TYPE_ATTENDU[type];
  if (!parentAttendu) {
    if (parentId) throw badRequest('Une direction ne peut pas avoir de parent');
    return;
  }
  if (!parentId) throw badRequest(`Un(e) ${type} doit avoir un parent de type ${parentAttendu}`);
  const { rows } = await query('SELECT type FROM rh_entites WHERE id = $1', [parentId]);
  if (!rows[0]) throw badRequest('Entité parente introuvable');
  if (rows[0].type !== parentAttendu) throw badRequest(`Le parent doit être de type ${parentAttendu}`);
}

const SELECT_BASE = `
  SELECT e.*, r.nom AS responsable_nom, r.prenom AS responsable_prenom,
         p.nom AS parent_nom
    FROM rh_entites e
    LEFT JOIN rh_employes r ON r.id = e.responsable_id
    LEFT JOIN rh_entites p ON p.id = e.parent_id
`;

router.get(
  '/',
  requirePermission('rh', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query(`${SELECT_BASE} ORDER BY e.type ASC, e.nom ASC`);
    res.json(rows);
  })
);

router.get(
  '/:id',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(`${SELECT_BASE} WHERE e.id = $1`, [req.params.id]);
    if (!rows[0]) throw notFound('Entité introuvable');
    const { rows: historique } = await query(
      `SELECT h.*, u.full_name AS created_by_nom
         FROM rh_entites_historique h LEFT JOIN users u ON u.id = h.created_by
        WHERE h.entite_id = $1 ORDER BY h.created_at DESC`,
      [req.params.id]
    );
    const { rows: interims } = await query(
      `SELECT i.*, t.nom AS titulaire_nom, t.prenom AS titulaire_prenom,
              a.nom AS interimaire_nom, a.prenom AS interimaire_prenom
         FROM rh_interims i
         JOIN rh_employes t ON t.id = i.titulaire_id
         JOIN rh_employes a ON a.id = i.interimaire_id
        WHERE i.entite_id = $1 ORDER BY i.date_debut DESC`,
      [req.params.id]
    );
    res.json({ ...rows[0], historique, interims });
  })
);

router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = entiteSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (nom et type requis)');
    const e = parsed.data;
    await validateHierarchie(e.type, e.parent_id);
    const { rows } = await query(
      `INSERT INTO rh_entites (nom, type, parent_id, responsable_id, created_by)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [e.nom, e.type, e.parent_id || null, e.responsable_id || null, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'entite', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = entiteSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const e = parsed.data;

    const entite = await withTransaction(async (client) => {
      const { rows: current } = await client.query('SELECT * FROM rh_entites WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!current[0]) throw notFound('Entité introuvable');
      const merged = { ...current[0], ...e };
      await validateHierarchie(merged.type, merged.parent_id);

      const { rows } = await client.query(
        `UPDATE rh_entites SET nom = $2, type = $3, parent_id = $4, responsable_id = $5, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [req.params.id, merged.nom, merged.type, merged.parent_id || null, merged.responsable_id || null]
      );

      for (const champ of ['parent_id', 'responsable_id']) {
        if (String(current[0][champ] || '') !== String(merged[champ] || '')) {
          await client.query(
            `INSERT INTO rh_entites_historique (entite_id, champ, ancienne_valeur, nouvelle_valeur, created_by)
             VALUES ($1,$2,$3,$4,$5)`,
            [req.params.id, champ, current[0][champ] || null, merged[champ] || null, req.user.id]
          );
        }
      }
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'entite', entityId: entite.id, ip: req.ip });
    res.json(entite);
  })
);

router.patch(
  '/:id/statut',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const active = Boolean(req.body?.is_active);
    if (!active) {
      const { rows: enfants } = await query(
        'SELECT 1 FROM rh_entites WHERE parent_id = $1 AND is_active = true LIMIT 1',
        [req.params.id]
      );
      if (enfants[0]) throw badRequest('Impossible de désactiver : des sous-entités actives en dépendent');
    }
    const { rows } = await query(
      'UPDATE rh_entites SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING *',
      [req.params.id, active]
    );
    if (!rows[0]) throw notFound('Entité introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'entite', entityId: rows[0].id, details: { is_active: active }, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
