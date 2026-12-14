import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { documentSchema, documentVersionSchema, typeDocumentSchema } from './administrative.schemas.js';

const router = Router();

const SELECT = `
  SELECT d.*, a.libelle AS archive_libelle, t.libelle AS type_libelle,
         CASE WHEN e.id IS NOT NULL THEN e.prenom || ' ' || e.nom END AS employe_nom,
         cl.nom AS client_nom, f.nom AS fournisseur_nom
    FROM administrative_documents d
    LEFT JOIN administrative_archives a ON a.id = d.archive_id
    LEFT JOIN administrative_types_documents t ON t.code = d.type_document
    LEFT JOIN rh_employes e ON e.id = d.employe_id
    LEFT JOIN commercial_clients cl ON cl.id = d.client_id
    LEFT JOIN fournisseurs f ON f.id = d.fournisseur_id`;

// ---- Types de documents (déclarés avant '/:id') ----

router.get(
  '/types',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT t.*, (SELECT count(*)::int FROM administrative_documents d WHERE d.type_document = t.code) AS nb_documents
         FROM administrative_types_documents t
        ${req.query.actifs === '1' ? 'WHERE t.actif = true' : ''}
        ORDER BY t.ordre, t.libelle`
    );
    res.json(rows);
  })
);

router.post(
  '/types',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = typeDocumentSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Libellé requis');
    const libelle = parsed.data.libelle;
    // Code technique dérivé du libellé (« Fiche de poste » → fiche_de_poste).
    const code = libelle.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
    if (!code) throw badRequest('Libellé invalide');
    const { rows: exists } = await query('SELECT 1 FROM administrative_types_documents WHERE code = $1', [code]);
    if (exists[0]) throw badRequest('Ce type existe déjà');
    const { rows } = await query(
      'INSERT INTO administrative_types_documents (code, libelle, ordre) VALUES ($1,$2,$3) RETURNING *',
      [code, libelle, parsed.data.ordre ?? 100]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'type_document', entityId: code, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/types/:code',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = typeDocumentSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const actif = typeof req.body?.actif === 'boolean' ? req.body.actif : null;
    const { rows } = await query(
      `UPDATE administrative_types_documents SET libelle = COALESCE($2, libelle), ordre = COALESCE($3, ordre), actif = COALESCE($4, actif)
        WHERE code = $1 RETURNING *`,
      [req.params.code, parsed.data.libelle ?? null, parsed.data.ordre ?? null, actif]
    );
    if (!rows[0]) throw notFound('Type introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'type_document', entityId: req.params.code, ip: req.ip });
    res.json(rows[0]);
  })
);

// Employés, clients et fournisseurs auxquels rattacher un document.
router.get(
  '/rattachements',
  requirePermission('administrative', 'read'),
  asyncHandler(async (_req, res) => {
    const [{ rows: employes }, { rows: clients }, { rows: fournisseurs }] = await Promise.all([
      query(`SELECT id, prenom || ' ' || nom AS nom, matricule FROM rh_employes WHERE statut <> 'sorti' ORDER BY nom, prenom`),
      query('SELECT id, nom FROM commercial_clients WHERE is_active = true ORDER BY nom'),
      query('SELECT id, nom FROM fournisseurs WHERE is_active = true ORDER BY nom'),
    ]);
    res.json({ employes, clients, fournisseurs });
  })
);

// ---- Documents ----

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    for (const champ of ['type_document', 'statut', 'employe_id', 'client_id', 'fournisseur_id']) {
      if (req.query[champ]) {
        params.push(req.query[champ]);
        where.push(`d.${champ} = $${params.length}`);
      }
    }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`(d.titre ILIKE $${params.length} OR d.numero ILIKE $${params.length})`);
    }
    const { rows } = await query(
      `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY d.date_document DESC, d.created_at DESC`,
      params
    );
    res.json(rows);
  })
);

router.get(
  '/:id',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(`${SELECT} WHERE d.id = $1`, [req.params.id]);
    if (!rows[0]) throw notFound('Document introuvable');
    const { rows: versions } = await query(
      `SELECT v.*, u.full_name AS remplacee_par_nom,
              (SELECT count(*)::int FROM pieces_jointes p WHERE p.module_code = 'administrative'
                 AND p.entity_type = 'document_version' AND p.entity_id = v.id::text) AS nb_fichiers
         FROM administrative_documents_versions v LEFT JOIN users u ON u.id = v.remplacee_par
        WHERE v.document_id = $1 ORDER BY v.version DESC`,
      [req.params.id]
    );
    res.json({ ...rows[0], versions });
  })
);

async function verifierType(code) {
  if (!code) return;
  const { rows } = await query('SELECT actif FROM administrative_types_documents WHERE code = $1', [code]);
  if (!rows[0]) throw badRequest('Type de document inconnu');
  if (!rows[0].actif) throw badRequest('Ce type de document est désactivé');
}

router.post(
  '/',
  requirePermission('administrative', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = documentSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (type et titre requis)');
    const d = parsed.data;
    await verifierType(d.type_document);
    const { rows } = await query(
      `INSERT INTO administrative_documents (type_document, titre, description, date_document, date_expiration, archive_id, created_by, employe_id, client_id, fournisseur_id)
       VALUES ($1,$2,$3,COALESCE($4, CURRENT_DATE),$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [d.type_document, d.titre, d.description || null, d.date_document || null, d.date_expiration || null, d.archive_id || null, req.user.id,
        d.employe_id || null, d.client_id || null, d.fournisseur_id || null]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'document', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = documentSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const d = parsed.data;
    if (d.type_document) await verifierType(d.type_document);
    // Rattachement : une valeur vide détache (null explicite), absente ne change rien.
    const rattache = (champ) => (champ in req.body ? [true, d[champ] || null] : [false, null]);
    const [chEmp, emp] = rattache('employe_id');
    const [chCli, cli] = rattache('client_id');
    const [chFou, fou] = rattache('fournisseur_id');
    const { rows } = await query(
      `UPDATE administrative_documents SET
         type_document = COALESCE($2, type_document), titre = COALESCE($3, titre),
         description = COALESCE($4, description), date_document = COALESCE($5, date_document),
         date_expiration = COALESCE($6, date_expiration), archive_id = COALESCE($7, archive_id),
         employe_id = CASE WHEN $8::boolean THEN $9::uuid ELSE employe_id END,
         client_id = CASE WHEN $10::boolean THEN $11::uuid ELSE client_id END,
         fournisseur_id = CASE WHEN $12::boolean THEN $13::uuid ELSE fournisseur_id END,
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, d.type_document, d.titre, d.description, d.date_document, d.date_expiration, d.archive_id, chEmp, emp, chCli, cli, chFou, fou]
    );
    if (!rows[0]) throw notFound('Document introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'document', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

// Nouvelle version : l'état courant (numéro, titre, dates, statut) est figé
// et ses fichiers lui sont rattachés ; le document repart en version n+1,
// avec ses nouvelles dates, prêt à recevoir les nouveaux fichiers.
router.post(
  '/:id/nouvelle-version',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = documentVersionSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const v = parsed.data;
    const doc = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM administrative_documents WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw notFound('Document introuvable');
      const d = rows[0];
      if (d.statut === 'archive') throw badRequest('Un document archivé ne reçoit plus de nouvelle version');
      const { rows: ver } = await client.query(
        `INSERT INTO administrative_documents_versions (document_id, version, titre, date_document, date_expiration, statut, commentaire, remplacee_par)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [d.id, d.version, d.titre, d.date_document, d.date_expiration, d.statut, v.commentaire || null, req.user.id]
      );
      await client.query(
        `UPDATE pieces_jointes SET entity_type = 'document_version', entity_id = $2
          WHERE module_code = 'administrative' AND entity_type = 'document' AND entity_id = $1`,
        [String(d.id), String(ver[0].id)]
      );
      const { rows: maj } = await client.query(
        `UPDATE administrative_documents SET version = version + 1,
                date_document = COALESCE($2, CURRENT_DATE), date_expiration = $3,
                statut = CASE WHEN $3::date IS NULL OR $3::date >= CURRENT_DATE THEN 'actif' ELSE 'expire' END,
                updated_at = now()
          WHERE id = $1 RETURNING *`,
        [d.id, v.date_document || null, v.date_expiration || null]
      );
      return maj[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'document', entityId: doc.id, details: { nouvelle_version: doc.version }, ip: req.ip });
    res.status(201).json(doc);
  })
);

router.post(
  '/:id/archiver',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const archiveId = req.body?.archive_id;
    if (!archiveId) throw badRequest('archive_id requis');
    const { rows } = await query(
      `UPDATE administrative_documents SET statut = 'archive', archive_id = $2, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, archiveId]
    );
    if (!rows[0]) throw notFound('Document introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'document', entityId: rows[0].id, details: { statut: 'archive' }, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
