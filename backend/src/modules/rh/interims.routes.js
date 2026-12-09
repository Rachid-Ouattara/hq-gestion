import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query } from '../../db/pool.js';
import { interimSchema } from './rh.schemas.js';

const router = Router();

const SELECT_BASE = `
  SELECT i.*, t.nom AS titulaire_nom, t.prenom AS titulaire_prenom,
         a.nom AS interimaire_nom, a.prenom AS interimaire_prenom, e.nom AS entite_nom
    FROM rh_interims i
    JOIN rh_employes t ON t.id = i.titulaire_id
    JOIN rh_employes a ON a.id = i.interimaire_id
    JOIN rh_entites e ON e.id = i.entite_id
`;

router.get(
  '/',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.entite_id) {
      params.push(req.query.entite_id);
      where.push(`i.entite_id = $${params.length}`);
    }
    const { rows } = await query(
      `${SELECT_BASE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.date_debut DESC`,
      params
    );
    res.json(rows);
  })
);

// Le titulaire est dérivé du responsable actuel de l'entité (jamais fourni
// par le client) : évite qu'on désigne un intérimaire au nom d'un
// titulaire qui ne l'est plus.
router.post(
  '/',
  requirePermission('rh', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = interimSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (entité, intérimaire et dates requis)');
    const d = parsed.data;
    if (new Date(d.date_fin) < new Date(d.date_debut)) throw badRequest('La date de fin doit être postérieure à la date de début');

    const { rows: entiteRows } = await query('SELECT responsable_id FROM rh_entites WHERE id = $1', [d.entite_id]);
    if (!entiteRows[0]) throw badRequest('Entité introuvable');
    if (!entiteRows[0].responsable_id) throw badRequest("Cette entité n'a pas de responsable désigné — impossible de créer un intérim");
    if (entiteRows[0].responsable_id === d.interimaire_id) throw badRequest('Le responsable actuel ne peut pas être son propre intérimaire');

    const { rows } = await query(
      `INSERT INTO rh_interims (entite_id, titulaire_id, interimaire_id, date_debut, date_fin, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [d.entite_id, entiteRows[0].responsable_id, d.interimaire_id, d.date_debut, d.date_fin, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'interim', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.delete(
  '/:id',
  requirePermission('rh', 'delete'),
  asyncHandler(async (req, res) => {
    const { rows } = await query('DELETE FROM rh_interims WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows[0]) throw notFound('Intérim introuvable');
    await logAudit({ userId: req.user.id, action: 'delete', moduleCode: 'rh', entityType: 'interim', entityId: req.params.id, ip: req.ip });
    res.status(204).send();
  })
);

export default router;
