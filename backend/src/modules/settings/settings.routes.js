import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { authenticate } from '../../middleware/auth.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { parametresEntrepriseSchema, representationSchema } from './settings.schemas.js';

const router = Router();
router.use(authenticate);

// Lecture ouverte à tout utilisateur authentifié : ces coordonnées servent
// de contexte d'en-tête PDF (ex. choix d'une représentation à la création
// d'un pro forma/facture), pas seulement à l'administration des paramètres.
router.get(
  '/entreprise',
  asyncHandler(async (_req, res) => {
    const { rows } = await query('SELECT * FROM parametres_entreprise WHERE id = 1');
    res.json(rows[0]);
  })
);

router.patch(
  '/entreprise',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = parametresEntrepriseSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (l\'adresse du webmail doit commencer par https://)');
    const p = parsed.data;
    const { rows } = await query(
      `UPDATE parametres_entreprise SET
         nom_legal = COALESCE($1, nom_legal), adresse = COALESCE($2, adresse),
         telephone = COALESCE($3, telephone), email = COALESCE($4, email),
         numero_fiscal = COALESCE($5, numero_fiscal), webmail_url = COALESCE($6, webmail_url), updated_at = now()
       WHERE id = 1 RETURNING *`,
      [p.nom_legal, p.adresse, p.telephone, p.email, p.numero_fiscal, p.webmail_url]
    );
    await logAudit({ userId: req.user.id, action: 'update', entityType: 'parametres_entreprise', entityId: 'entreprise', ip: req.ip });
    res.json(rows[0]);
  })
);

// Représentations par pays — en-tête PDF des pro forma/factures émis sous
// leur nom (facturation multi-pays). Indépendant de parametres_entreprise,
// qui continue de servir les bons de commande et bulletins de paie.
router.get(
  '/representations',
  asyncHandler(async (_req, res) => {
    const { rows } = await query('SELECT * FROM parametres_representations ORDER BY pays ASC');
    res.json(rows);
  })
);

router.post(
  '/representations',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = representationSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (pays et nom légal requis)');
    const r = parsed.data;
    const { rows } = await query(
      `INSERT INTO parametres_representations (pays, nom_legal, adresse, telephone, email, numero_fiscal)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [r.pays, r.nom_legal, r.adresse || null, r.telephone || null, r.email || null, r.numero_fiscal || null]
    );
    await logAudit({ userId: req.user.id, action: 'create', entityType: 'representation', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/representations/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = representationSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const r = parsed.data;
    const { rows } = await query(
      `UPDATE parametres_representations SET
         pays = COALESCE($2, pays), nom_legal = COALESCE($3, nom_legal), adresse = COALESCE($4, adresse),
         telephone = COALESCE($5, telephone), email = COALESCE($6, email), numero_fiscal = COALESCE($7, numero_fiscal),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, r.pays, r.nom_legal, r.adresse, r.telephone, r.email, r.numero_fiscal]
    );
    if (!rows[0]) throw notFound('Représentation introuvable');
    await logAudit({ userId: req.user.id, action: 'update', entityType: 'representation', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.patch(
  '/representations/:id/defaut',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const rows = await withTransaction(async (client) => {
      const { rows: targetRows } = await client.query('SELECT id FROM parametres_representations WHERE id = $1', [req.params.id]);
      if (!targetRows[0]) throw notFound('Représentation introuvable');
      await client.query('UPDATE parametres_representations SET est_defaut = false, updated_at = now() WHERE est_defaut = true');
      const { rows: updated } = await client.query(
        'UPDATE parametres_representations SET est_defaut = true, updated_at = now() WHERE id = $1 RETURNING *',
        [req.params.id]
      );
      return updated;
    });
    await logAudit({ userId: req.user.id, action: 'update', entityType: 'representation', entityId: rows[0].id, details: { est_defaut: true }, ip: req.ip });
    res.json(rows[0]);
  })
);

router.delete(
  '/representations/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { rows: targetRows } = await query('SELECT est_defaut FROM parametres_representations WHERE id = $1', [req.params.id]);
    if (!targetRows[0]) throw notFound('Représentation introuvable');
    if (targetRows[0].est_defaut) throw badRequest('Impossible de supprimer la représentation par défaut — définissez-en une autre par défaut au préalable');
    await query('DELETE FROM parametres_representations WHERE id = $1', [req.params.id]);
    await logAudit({ userId: req.user.id, action: 'delete', entityType: 'representation', entityId: req.params.id, ip: req.ip });
    res.status(204).send();
  })
);

export default router;
