import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { archiveSchema } from './administrative.schemas.js';

const router = Router();

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.statut) {
      params.push(req.query.statut);
      where.push(`a.statut = $${params.length}`);
    }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`(a.libelle ILIKE $${params.length} OR a.code ILIKE $${params.length})`);
    }
    const { rows } = await query(
      `SELECT a.*, u.full_name AS responsable_nom, p.libelle AS parent_libelle, c.nom AS client_nom
         FROM administrative_archives a
         LEFT JOIN users u ON u.id = a.responsable_id
         LEFT JOIN administrative_archives p ON p.id = a.parent_id
         LEFT JOIN commercial_clients c ON c.id = a.client_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY a.created_at DESC`,
      params
    );
    res.json(rows);
  })
);

router.get(
  '/:id',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT a.*, u.full_name AS responsable_nom, p.libelle AS parent_libelle, c.nom AS client_nom
         FROM administrative_archives a
         LEFT JOIN users u ON u.id = a.responsable_id
         LEFT JOIN administrative_archives p ON p.id = a.parent_id
         LEFT JOIN commercial_clients c ON c.id = a.client_id
        WHERE a.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Dossier introuvable');
    res.json(rows[0]);
  })
);

router.get(
  '/:id/contenu',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows: exists } = await query('SELECT 1 FROM administrative_archives WHERE id = $1', [req.params.id]);
    if (!exists[0]) throw notFound('Dossier introuvable');

    const { rows: sous_dossiers } = await query(
      `SELECT a.*, u.full_name AS responsable_nom, c.nom AS client_nom
         FROM administrative_archives a
         LEFT JOIN users u ON u.id = a.responsable_id
         LEFT JOIN commercial_clients c ON c.id = a.client_id
        WHERE a.parent_id = $1
        ORDER BY a.libelle ASC`,
      [req.params.id]
    );

    const { rows: documents } = await query(
      `SELECT * FROM administrative_documents WHERE archive_id = $1
        ORDER BY date_document DESC, created_at DESC`,
      [req.params.id]
    );

    const courrierParams = [req.params.id];
    let courrierWhere = 'c.archive_id = $1';
    if (!req.user.is_staff) {
      courrierParams.push(req.user.id);
      courrierWhere += ' AND c.created_by = $2';
    }
    const { rows: courriers } = await query(
      `SELECT c.*, u.full_name AS traite_par_nom
         FROM administrative_courrier c LEFT JOIN users u ON u.id = c.traite_par
        WHERE ${courrierWhere}
        ORDER BY c.date_courrier DESC, c.created_at DESC`,
      courrierParams
    );

    const { rows: ancestors } = await query(
      `WITH RECURSIVE anc AS (
         SELECT id, parent_id, code, libelle, 0 AS lvl FROM administrative_archives WHERE id = $1
         UNION ALL
         SELECT a.id, a.parent_id, a.code, a.libelle, anc.lvl + 1
           FROM administrative_archives a JOIN anc ON a.id = anc.parent_id
       )
       SELECT id, code, libelle FROM anc WHERE id != $1 ORDER BY lvl DESC`,
      [req.params.id]
    );

    res.json({ sous_dossiers, documents, courriers, ancestors });
  })
);

router.post(
  '/',
  requirePermission('administrative', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = archiveSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (code et libellé requis)');
    const a = parsed.data;
    const { rows } = await query(
      `INSERT INTO administrative_archives (code, libelle, type_support, emplacement, responsable_id, observations, parent_id, client_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [a.code, a.libelle, a.type_support || 'physique', a.emplacement || null, a.responsable_id || null, a.observations || null, a.parent_id || null, a.client_id || null, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'archive', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = archiveSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const a = parsed.data;

    const archive = await withTransaction(async (client) => {
      const { rows: current } = await client.query('SELECT * FROM administrative_archives WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!current[0]) throw notFound('Dossier introuvable');

      if (a.parent_id) {
        const { rows: chain } = await client.query(
          `WITH RECURSIVE chain AS (
             SELECT id, parent_id FROM administrative_archives WHERE id = $1
             UNION ALL
             SELECT anc.id, anc.parent_id FROM administrative_archives anc JOIN chain c ON anc.id = c.parent_id
           )
           SELECT array_agg(id) AS ids FROM chain`,
          [a.parent_id]
        );
        const ids = chain[0]?.ids || [];
        if (ids.length === 0) throw badRequest('Dossier parent introuvable');
        if (ids.includes(req.params.id)) throw badRequest('Affectation impossible : ce dossier deviendrait son propre ancêtre.');
      }

      const { rows } = await client.query(
        `UPDATE administrative_archives SET
           code = COALESCE($2, code), libelle = COALESCE($3, libelle),
           type_support = COALESCE($4, type_support), emplacement = COALESCE($5, emplacement),
           responsable_id = COALESCE($6, responsable_id), observations = COALESCE($7, observations),
           parent_id = COALESCE($8, parent_id), client_id = COALESCE($9, client_id),
           updated_at = now()
         WHERE id = $1 RETURNING *`,
        [req.params.id, a.code, a.libelle, a.type_support, a.emplacement, a.responsable_id, a.observations, a.parent_id, a.client_id]
      );
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'archive', entityId: archive.id, details: { parent_id: a.parent_id, client_id: a.client_id }, ip: req.ip });
    res.json(archive);
  })
);

router.post(
  '/:id/cloturer',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `UPDATE administrative_archives SET statut = 'clos', date_cloture = CURRENT_DATE, updated_at = now()
       WHERE id = $1 AND statut = 'ouvert' RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) throw badRequest('Seul un dossier ouvert peut être clôturé');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'archive', entityId: rows[0].id, details: { statut: 'clos' }, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
