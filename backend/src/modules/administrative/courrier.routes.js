import { Router } from 'express';
import { join } from 'node:path';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { notifyRole, notifyUser } from '../../lib/notifications.js';
import { sendCourrierEmail } from '../../lib/mailer.js';
import { UPLOAD_DIR } from '../attachments/storage.js';
import { courrierSchema, courrierEnvoiSchema } from './administrative.schemas.js';

const STATUT_ORDER = ['nouveau', 'en_traitement', 'traite'];

const router = Router();
const STAFF_ROLES = ['admin', 'secretaire', 'direction'];

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (!STAFF_ROLES.includes(req.user.role_code)) {
      params.push(req.user.id);
      where.push(`c.created_by = $${params.length}`);
    }
    if (req.query.sens) {
      params.push(req.query.sens);
      where.push(`c.sens = $${params.length}`);
    }
    if (req.query.statut) {
      params.push(req.query.statut);
      where.push(`c.statut = $${params.length}`);
    }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`(c.objet ILIKE $${params.length} OR c.correspondant ILIKE $${params.length})`);
    }
    const { rows } = await query(
      `SELECT c.*, a.libelle AS archive_libelle, u.full_name AS traite_par_nom
         FROM administrative_courrier c
         LEFT JOIN administrative_archives a ON a.id = c.archive_id
         LEFT JOIN users u ON u.id = c.traite_par
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY c.date_courrier DESC, c.created_at DESC`,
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
      `SELECT c.*, a.libelle AS archive_libelle, u.full_name AS traite_par_nom
         FROM administrative_courrier c
         LEFT JOIN administrative_archives a ON a.id = c.archive_id
         LEFT JOIN users u ON u.id = c.traite_par
        WHERE c.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Courrier introuvable');
    if (!STAFF_ROLES.includes(req.user.role_code) && rows[0].created_by !== req.user.id) throw notFound('Courrier introuvable');
    res.json(rows[0]);
  })
);

router.post(
  '/',
  requirePermission('administrative', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = courrierSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (sens, objet et correspondant requis)');
    const c = parsed.data;
    const isSelfService = !STAFF_ROLES.includes(req.user.role_code);

    const courrier = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO administrative_courrier (sens, objet, correspondant, date_courrier, mode_transmission, traite_par, observations, created_by)
         VALUES ($1,$2,$3,COALESCE($4, CURRENT_DATE),$5,$6,$7,$6)
         RETURNING *`,
        [c.sens, c.objet, c.correspondant, c.date_courrier || null, c.mode_transmission || null, req.user.id, c.observations || null]
      );
      if (isSelfService) {
        await notifyRole(client, {
          roleCode: 'secretaire',
          titre: 'Nouveau courrier à traiter',
          message: `${req.user.full_name || 'Un employé'} a soumis un courrier : ${rows[0].objet}.`,
          moduleCode: 'administrative',
          entityType: 'courrier',
          entityId: rows[0].id,
        });
      }
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'courrier', entityId: courrier.id, ip: req.ip });
    res.status(201).json(courrier);
  })
);

router.patch(
  '/:id',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = courrierSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const c = parsed.data;
    const { rows } = await query(
      `UPDATE administrative_courrier SET
         objet = COALESCE($2, objet), correspondant = COALESCE($3, correspondant),
         date_courrier = COALESCE($4, date_courrier), mode_transmission = COALESCE($5, mode_transmission),
         observations = COALESCE($6, observations), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, c.objet, c.correspondant, c.date_courrier, c.mode_transmission, c.observations]
    );
    if (!rows[0]) throw notFound('Courrier introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.post(
  '/:id/statut',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const statut = req.body?.statut;
    if (!STATUT_ORDER.includes(statut)) throw badRequest('Statut invalide');

    const courrier = await withTransaction(async (client) => {
      const { rows: current } = await client.query(
        'SELECT * FROM administrative_courrier WHERE id = $1 FOR UPDATE',
        [req.params.id]
      );
      if (!current[0]) throw notFound('Courrier introuvable');
      const currentIndex = STATUT_ORDER.indexOf(current[0].statut);
      const targetIndex = STATUT_ORDER.indexOf(statut);
      if (currentIndex === -1 || targetIndex !== currentIndex + 1) {
        throw badRequest(`Un courrier « ${current[0].statut} » ne peut passer qu'à l'étape suivante`);
      }

      const { rows } = await client.query(
        `UPDATE administrative_courrier SET statut = $2, traite_par = $3, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [req.params.id, statut, req.user.id]
      );

      if (statut === 'traite' && rows[0].created_by && rows[0].created_by !== req.user.id) {
        await notifyUser(client, {
          userId: rows[0].created_by,
          titre: 'Votre courrier a été traité',
          message: `Le courrier « ${rows[0].objet} » (${rows[0].numero}) a été traité.`,
          moduleCode: 'administrative',
          entityType: 'courrier',
          entityId: rows[0].id,
        });
      }

      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: courrier.id, details: { statut }, ip: req.ip });
    res.json(courrier);
  })
);

router.post(
  '/:id/envoyer',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = courrierEnvoiSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message || 'Destinataire invalide');
    const { destinataire, message } = parsed.data;

    const { rows } = await query('SELECT * FROM administrative_courrier WHERE id = $1', [req.params.id]);
    if (!rows[0]) throw notFound('Courrier introuvable');
    const courrier = rows[0];
    if (courrier.sens !== 'sortant') throw badRequest('Seul un courrier sortant peut être envoyé par e-mail');

    const { rows: pieces } = await query(
      `SELECT nom_original, chemin_stockage, type_mime FROM pieces_jointes
        WHERE module_code = 'administrative' AND entity_type = 'courrier' AND entity_id = $1`,
      [req.params.id]
    );

    try {
      await sendCourrierEmail({
        to: destinataire,
        numero: courrier.numero,
        objet: courrier.objet,
        message,
        senderName: req.user.full_name,
        attachments: pieces.map((pj) => ({
          filename: pj.nom_original,
          path: join(UPLOAD_DIR, pj.chemin_stockage),
          contentType: pj.type_mime,
        })),
      });
    } catch (err) {
      // Erreur attendue et actionnable (SMTP non configuré, rejet du
      // fournisseur…) — on en fait un 400 explicite plutôt que le 500
      // générique du gestionnaire d'erreurs, qui masque le message par
      // sécurité pour toute Error non typée.
      throw badRequest(err.message);
    }

    await logAudit({
      userId: req.user.id,
      action: 'update',
      moduleCode: 'administrative',
      entityType: 'courrier',
      entityId: courrier.id,
      details: { envoye_a: destinataire, pieces_jointes: pieces.length },
      ip: req.ip,
    });
    res.json({ envoye: true, destinataire, pieces_jointes: pieces.length });
  })
);

router.post(
  '/:id/archiver',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const archiveId = req.body?.archive_id;
    if (!archiveId) throw badRequest('archive_id requis');
    const { rows } = await query(
      `UPDATE administrative_courrier SET statut = 'archive', archive_id = $2, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, archiveId]
    );
    if (!rows[0]) throw notFound('Courrier introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: rows[0].id, details: { statut: 'archive' }, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
