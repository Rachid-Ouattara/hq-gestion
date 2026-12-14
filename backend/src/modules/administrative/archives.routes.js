import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { archiveSchema, pretArchiveSchema, sortFinalSchema } from './administrative.schemas.js';
import { notifyUser } from '../../lib/notifications.js';

const router = Router();

// Fin de la durée de conservation (à compter de la clôture), échéance
// atteinte, et prêt en cours d'un dossier physique.
const EXTRA = `(a.date_cloture + make_interval(years => a.duree_conservation_ans))::date AS date_fin_conservation,
  (a.statut = 'clos' AND a.duree_conservation_ans IS NOT NULL
     AND (a.date_cloture + make_interval(years => a.duree_conservation_ans))::date <= CURRENT_DATE) AS dua_echue,
  pr.id AS pret_id, pr.date_retour_prevue AS pret_retour_prevu, pe.full_name AS pret_emprunteur_nom,
  (pr.id IS NOT NULL AND pr.date_retour_prevue < CURRENT_DATE) AS pret_en_retard`;
const JOIN_PRET = `LEFT JOIN administrative_archives_prets pr ON pr.archive_id = a.id AND pr.date_retour IS NULL
         LEFT JOIN users pe ON pe.id = pr.emprunteur_id`;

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
    if (req.query.dua === 'echue') {
      where.push(`a.statut = 'clos' AND a.duree_conservation_ans IS NOT NULL
                  AND (a.date_cloture + make_interval(years => a.duree_conservation_ans))::date <= CURRENT_DATE`);
    }
    if (req.query.prete === '1') where.push('pr.id IS NOT NULL');
    const { rows } = await query(
      `SELECT a.*, u.full_name AS responsable_nom, p.libelle AS parent_libelle, c.nom AS client_nom, ${EXTRA}
         FROM administrative_archives a
         LEFT JOIN users u ON u.id = a.responsable_id
         LEFT JOIN administrative_archives p ON p.id = a.parent_id
         LEFT JOIN commercial_clients c ON c.id = a.client_id
         ${JOIN_PRET}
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
      `SELECT a.*, u.full_name AS responsable_nom, p.libelle AS parent_libelle, c.nom AS client_nom, ${EXTRA}
         FROM administrative_archives a
         LEFT JOIN users u ON u.id = a.responsable_id
         LEFT JOIN administrative_archives p ON p.id = a.parent_id
         LEFT JOIN commercial_clients c ON c.id = a.client_id
         ${JOIN_PRET}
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
      `INSERT INTO administrative_archives (code, libelle, type_support, emplacement, responsable_id, observations, parent_id, client_id, created_by, duree_conservation_ans, sort_final)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [a.code, a.libelle, a.type_support || 'physique', a.emplacement || null, a.responsable_id || null, a.observations || null, a.parent_id || null, a.client_id || null, req.user.id, a.duree_conservation_ans ?? null, a.sort_final || null]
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
           duree_conservation_ans = COALESCE($10, duree_conservation_ans), sort_final = COALESCE($11, sort_final),
           dua_alerte_le = CASE WHEN $10::int IS NOT NULL THEN NULL ELSE dua_alerte_le END,
           updated_at = now()
         WHERE id = $1 RETURNING *`,
        [req.params.id, a.code, a.libelle, a.type_support, a.emplacement, a.responsable_id, a.observations, a.parent_id, a.client_id, a.duree_conservation_ans ?? null, a.sort_final ?? null]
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

// ---- Prêts des dossiers physiques ----

router.get(
  '/:id/prets',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT p.*, e.full_name AS emprunteur_nom, pp.full_name AS pret_par_nom, rr.full_name AS retour_recu_par_nom,
              (p.date_retour IS NULL AND p.date_retour_prevue < CURRENT_DATE) AS en_retard
         FROM administrative_archives_prets p
         JOIN users e ON e.id = p.emprunteur_id
         LEFT JOIN users pp ON pp.id = p.pret_par
         LEFT JOIN users rr ON rr.id = p.retour_recu_par
        WHERE p.archive_id = $1
        ORDER BY p.date_pret DESC`,
      [req.params.id]
    );
    res.json(rows);
  })
);

router.post(
  '/:id/preter',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = pretArchiveSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Emprunteur et date de retour prévue requis');
    const d = parsed.data;
    if (d.date_retour_prevue < new Date().toISOString().slice(0, 10)) throw badRequest('La date de retour prévue est déjà passée');
    const pret = await withTransaction(async (client) => {
      const { rows: arch } = await client.query('SELECT * FROM administrative_archives WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!arch[0]) throw notFound('Dossier introuvable');
      if (arch[0].type_support !== 'physique') throw badRequest('Seul un dossier physique peut être prêté');
      if (['detruit', 'verse'].includes(arch[0].statut)) throw badRequest("Ce dossier n'est plus dans nos archives");
      const { rows: enCours } = await client.query('SELECT 1 FROM administrative_archives_prets WHERE archive_id = $1 AND date_retour IS NULL', [req.params.id]);
      if (enCours[0]) throw badRequest('Ce dossier est déjà prêté : enregistrez d’abord son retour');
      const { rows } = await client.query(
        `INSERT INTO administrative_archives_prets (archive_id, emprunteur_id, motif, date_retour_prevue, pret_par)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [req.params.id, d.emprunteur_id, d.motif || null, d.date_retour_prevue, req.user.id]
      );
      if (d.emprunteur_id !== req.user.id) {
        await notifyUser(client, {
          userId: d.emprunteur_id, titre: 'Dossier d’archive emprunté',
          message: `${arch[0].code} — ${arch[0].libelle}, à rendre le ${new Date(d.date_retour_prevue).toLocaleDateString('fr-FR')}.`,
          moduleCode: 'administrative', entityType: 'archive', entityId: arch[0].id,
        });
      }
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'archive', entityId: req.params.id, details: { pret: pret.id, emprunteur: d.emprunteur_id }, ip: req.ip });
    res.status(201).json(pret);
  })
);

router.post(
  '/:id/retour',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `UPDATE administrative_archives_prets SET date_retour = now(), retour_recu_par = $2
        WHERE archive_id = $1 AND date_retour IS NULL RETURNING *`,
      [req.params.id, req.user.id]
    );
    if (!rows[0]) throw badRequest("Ce dossier n'est pas en prêt");
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'archive', entityId: req.params.id, details: { retour: rows[0].id }, ip: req.ip });
    res.json(rows[0]);
  })
);

// ---- Sort final (fin de la durée de conservation) ----
// Destruction ou versement : exécuté par la Direction (droit validate),
// sur un dossier clos dont la durée de conservation est échue.
router.post(
  '/:id/sort-final',
  requirePermission('administrative', 'validate'),
  asyncHandler(async (req, res) => {
    const parsed = sortFinalSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Référence du procès-verbal requise');
    const archive = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT a.*, (a.date_cloture + make_interval(years => a.duree_conservation_ans))::date AS date_fin
           FROM administrative_archives a WHERE a.id = $1 FOR UPDATE`,
        [req.params.id]
      );
      const a = rows[0];
      if (!a) throw notFound('Dossier introuvable');
      if (a.statut !== 'clos') throw badRequest('Seul un dossier clos peut recevoir son sort final');
      if (!['destruction', 'versement'].includes(a.sort_final)) throw badRequest('Ce dossier est à conserver : aucun sort final à exécuter');
      if (!a.date_fin || a.date_fin > new Date()) throw badRequest('La durée de conservation de ce dossier n’est pas encore échue');
      const { rows: pret } = await client.query('SELECT 1 FROM administrative_archives_prets WHERE archive_id = $1 AND date_retour IS NULL', [a.id]);
      if (pret[0]) throw badRequest('Ce dossier est en prêt : enregistrez son retour avant');
      const { rows: sousDossiers } = await client.query(
        "SELECT count(*)::int AS n FROM administrative_archives WHERE parent_id = $1 AND statut NOT IN ('detruit','verse')", [a.id]
      );
      if (sousDossiers[0].n > 0) throw badRequest(`Ce dossier contient ${sousDossiers[0].n} sous-dossier(s) encore conservé(s)`);
      const { rows: maj } = await client.query(
        `UPDATE administrative_archives SET statut = $2, sort_execute_le = now(), sort_execute_par = $3, sort_pv_reference = $4, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [a.id, a.sort_final === 'destruction' ? 'detruit' : 'verse', req.user.id, parsed.data.pv_reference]
      );
      return maj[0];
    });
    await logAudit({ userId: req.user.id, action: 'validate', moduleCode: 'administrative', entityType: 'archive', entityId: archive.id, details: { sort_final: archive.statut, pv: archive.sort_pv_reference }, ip: req.ip });
    res.json(archive);
  })
);

export default router;
