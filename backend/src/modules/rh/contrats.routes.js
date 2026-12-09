import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission, requireStaff } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction, pool } from '../../db/pool.js';
import { contratSchema, avenantSchema } from './rh.schemas.js';
import { resolveSelfEmploye } from './scope.js';
import { newDocument, drawLetterhead, formatNumber } from '../../lib/pdf/documentPdf.js';

const router = Router();

const SELECT_BASE = `
  SELECT c.*, e.nom AS employe_nom, e.prenom AS employe_prenom,
         (c.date_fin IS NOT NULL AND c.statut = 'actif' AND c.date_fin <= CURRENT_DATE + INTERVAL '30 days') AS echeance_proche
    FROM rh_contrats c
    JOIN rh_employes e ON e.id = c.employe_id
`;

async function chargerParametres(runner) {
  const { rows } = await runner.query('SELECT * FROM rh_parametres_contrats WHERE id = 1');
  return rows[0];
}

async function chargerChaineContrats(runner, contratId) {
  const { rows } = await runner.query(
    `WITH RECURSIVE chaine AS (
       SELECT * FROM rh_contrats WHERE id = $1
       UNION ALL
       SELECT c.* FROM rh_contrats c JOIN chaine ch ON c.id = ch.contrat_precedent_id
     )
     SELECT * FROM chaine ORDER BY date_debut ASC`,
    [contratId]
  );
  return rows;
}

async function calculerRenouvellementInfo(runner, contratId) {
  const chaine = await chargerChaineContrats(runner, contratId);
  const parametres = await chargerParametres(runner);
  const cdds = chaine.filter((c) => c.type_contrat === 'cdd');
  const dureeJours = cdds.reduce((sum, c) => {
    const fin = c.date_fin ? new Date(c.date_fin) : new Date();
    return sum + Math.max(0, (fin - new Date(c.date_debut)) / (1000 * 60 * 60 * 24));
  }, 0);
  const dureeMois = Math.round(dureeJours / 30);
  const nombreRenouvellements = chaine.length - 1;
  return {
    nombre_renouvellements: nombreRenouvellements,
    duree_cumulee_mois: dureeMois,
    limite_renouvellements: parametres.cdd_renouvellements_max,
    limite_duree_mois: parametres.cdd_duree_max_mois,
    limite_atteinte: nombreRenouvellements >= parametres.cdd_renouvellements_max || dureeMois >= parametres.cdd_duree_max_mois,
  };
}

// Applique un avenant (immédiatement ou depuis le job) : met à jour le
// contrat et cascade sur l'employé pour rester cohérent avec le dossier.
// Exportée pour être réutilisée par le job rhEffectiveDated (DRY).
export async function appliquerAvenant(client, avenant) {
  const { rows: contratRows } = await client.query('SELECT * FROM rh_contrats WHERE id = $1', [avenant.contrat_id]);
  const contrat = contratRows[0];
  if (!contrat) return;
  if (avenant.type_modification === 'salaire') {
    const montant = Number(avenant.nouvelle_valeur);
    await client.query('UPDATE rh_contrats SET salaire_base = $2, updated_at = now() WHERE id = $1', [contrat.id, montant]);
    await client.query('UPDATE rh_employes SET salaire_base = $2, updated_at = now() WHERE id = $1', [contrat.employe_id, montant]);
  } else if (avenant.type_modification === 'poste') {
    await client.query('UPDATE rh_contrats SET poste = $2, updated_at = now() WHERE id = $1', [contrat.id, avenant.nouvelle_valeur]);
    await client.query('UPDATE rh_employes SET poste = $2, updated_at = now() WHERE id = $1', [contrat.employe_id, avenant.nouvelle_valeur]);
  } else if (avenant.type_modification === 'duree') {
    await client.query('UPDATE rh_contrats SET date_fin = $2, updated_at = now() WHERE id = $1', [contrat.id, avenant.nouvelle_valeur]);
  } else if (avenant.type_modification === 'lieu') {
    await client.query('UPDATE rh_contrats SET site_id = $2, updated_at = now() WHERE id = $1', [contrat.id, avenant.nouvelle_valeur]);
    await client.query('UPDATE rh_employes SET site_id = $2, updated_at = now() WHERE id = $1', [contrat.employe_id, avenant.nouvelle_valeur]);
  }
}

async function envoyerContratPdf(res, contratId) {
  const { rows } = await query(
    `SELECT c.*, e.nom, e.prenom, e.matricule, en.nom AS entite_nom, s.nom AS site_nom
       FROM rh_contrats c
       JOIN rh_employes e ON e.id = c.employe_id
       LEFT JOIN rh_entites en ON en.id = e.entite_id
       LEFT JOIN rh_sites s ON s.id = COALESCE(c.site_id, e.site_id)
      WHERE c.id = $1`,
    [contratId]
  );
  if (!rows[0]) throw notFound('Contrat introuvable');
  const c = rows[0];

  const { rows: modeleRows } = await query('SELECT corps FROM rh_modeles_contrats WHERE type_contrat = $1', [c.type_contrat]);
  if (!modeleRows[0]) throw badRequest('Aucun modèle de contrat pour ce type');

  const { rows: entrepriseRows } = await query('SELECT * FROM parametres_entreprise WHERE id = 1');
  const entreprise = entrepriseRows[0] || {};

  const placeholders = {
    entreprise: entreprise.nom_legal || 'Headquarters',
    nom: c.nom,
    prenom: c.prenom,
    matricule: c.matricule,
    poste: c.poste || '—',
    entite: c.entite_nom || '—',
    site_mention: c.site_nom ? `, site de ${c.site_nom}` : '',
    date_debut: new Date(c.date_debut).toLocaleDateString('fr-FR'),
    date_fin: c.date_fin ? new Date(c.date_fin).toLocaleDateString('fr-FR') : 'indéterminée',
    date_fin_mention: c.date_fin ? ` jusqu'au ${new Date(c.date_fin).toLocaleDateString('fr-FR')}` : '',
    motif: c.motif || '—',
    salaire_base: formatNumber(c.salaire_base),
    date_jour: new Date().toLocaleDateString('fr-FR'),
  };
  const corps = modeleRows[0].corps.replace(/\{\{(\w+)\}\}/g, (_, key) => placeholders[key] ?? '');

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${c.numero}.pdf"`);
  const doc = newDocument();
  doc.pipe(res);
  drawLetterhead(doc, entreprise, { titre: 'CONTRAT DE TRAVAIL', numero: c.numero, date: new Date().toLocaleDateString('fr-FR') });
  doc.font('Helvetica').fontSize(10).fillColor('#000').text(corps, { align: 'justify' });
  doc.end();
}

// Self-service (US-CTR-08) — placé avant requireStaff pour rester
// accessible aux rôles formateur/employe, sur le modèle de
// GET /rh/employes/me (resolveSelfEmploye).
router.get(
  '/mes-contrats',
  asyncHandler(async (req, res) => {
    const employeId = await resolveSelfEmploye(req);
    if (!employeId) return res.json([]);
    const { rows } = await query(
      `SELECT * FROM rh_contrats WHERE employe_id = $1 ORDER BY date_debut DESC`,
      [employeId]
    );
    res.json(rows);
  })
);

router.get(
  '/mes-contrats/:id/pdf',
  asyncHandler(async (req, res) => {
    const employeId = await resolveSelfEmploye(req);
    if (!employeId) throw notFound('Contrat introuvable');
    const { rows } = await query('SELECT id FROM rh_contrats WHERE id = $1 AND employe_id = $2', [req.params.id, employeId]);
    if (!rows[0]) throw notFound('Contrat introuvable');
    await envoyerContratPdf(res, req.params.id);
  })
);

router.use(requireStaff);

router.get(
  '/',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.employe_id) {
      params.push(req.query.employe_id);
      where.push(`c.employe_id = $${params.length}`);
    }
    if (req.query.statut) {
      params.push(req.query.statut);
      where.push(`c.statut = $${params.length}`);
    }
    const { rows } = await query(
      `${SELECT_BASE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.date_debut DESC`,
      params
    );
    res.json(rows);
  })
);

router.get(
  '/:id',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(`${SELECT_BASE} WHERE c.id = $1`, [req.params.id]);
    if (!rows[0]) throw notFound('Contrat introuvable');
    res.json(rows[0]);
  })
);

router.get(
  '/:id/renouvellement-info',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query('SELECT id FROM rh_contrats WHERE id = $1', [req.params.id]);
    if (!rows[0]) throw notFound('Contrat introuvable');
    const info = await calculerRenouvellementInfo(pool, req.params.id);
    res.json(info);
  })
);

router.get(
  '/:id/avenants',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT a.*, u.full_name AS created_by_nom FROM rh_contrats_avenants a
         LEFT JOIN users u ON u.id = a.created_by
        WHERE a.contrat_id = $1 ORDER BY a.date_effet DESC, a.created_at DESC`,
      [req.params.id]
    );
    res.json(rows);
  })
);

router.get(
  '/:id/pdf',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    await envoyerContratPdf(res, req.params.id);
  })
);

router.post(
  '/',
  requirePermission('rh', 'create'),
  asyncHandler(async (req, res) => {
    const bodySchema = contratSchema.safeParse(req.body);
    if (!bodySchema.success) throw badRequest('Champs invalides (type de contrat et date de début requis)');
    const employeId = req.body?.employe_id;
    if (!employeId) throw badRequest('employe_id requis');
    const c = bodySchema.data;
    if (c.type_contrat === 'cdd' && (!c.date_fin || !c.motif)) {
      throw badRequest('Pour un CDD, la date de fin et le motif sont obligatoires');
    }

    const contrat = await withTransaction(async (client) => {
      const { rows: empRows } = await client.query('SELECT id FROM rh_employes WHERE id = $1', [employeId]);
      if (!empRows[0]) throw badRequest('Employé introuvable');

      const parametres = await chargerParametres(client);
      const joursEssai = c.type_contrat === 'cdi' ? parametres.periode_essai_jours_cdi : parametres.periode_essai_jours_cdd;
      const periodeEssaiFin = new Date(c.date_debut);
      periodeEssaiFin.setDate(periodeEssaiFin.getDate() + joursEssai);

      const { rows } = await client.query(
        `INSERT INTO rh_contrats (employe_id, type_contrat, poste, site_id, date_debut, date_fin, motif, salaire_base, notes, periode_essai_fin, periode_essai_statut, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'en_cours',$11)
         RETURNING *`,
        [employeId, c.type_contrat, c.poste || null, c.site_id || null, c.date_debut, c.date_fin || null, c.motif || null, c.salaire_base ?? 0, c.notes || null, periodeEssaiFin.toISOString().slice(0, 10), req.user.id]
      );
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'contrat', entityId: contrat.id, ip: req.ip });
    res.status(201).json(contrat);
  })
);

router.patch(
  '/:id',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const { rows: currentRows } = await query('SELECT signe FROM rh_contrats WHERE id = $1', [req.params.id]);
    if (!currentRows[0]) throw notFound('Contrat introuvable');
    if (currentRows[0].signe) throw badRequest('Ce contrat est signé et ne peut plus être modifié directement — créez un avenant');

    const parsed = contratSchema.partial({ type_contrat: true, date_debut: true }).safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const c = parsed.data;
    const { rows } = await query(
      `UPDATE rh_contrats SET
         type_contrat = COALESCE($2, type_contrat), poste = COALESCE($3, poste), site_id = COALESCE($4, site_id),
         date_debut = COALESCE($5, date_debut), date_fin = COALESCE($6, date_fin), motif = COALESCE($7, motif),
         salaire_base = COALESCE($8, salaire_base), notes = COALESCE($9, notes), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, c.type_contrat, c.poste, c.site_id, c.date_debut, c.date_fin, c.motif, c.salaire_base, c.notes]
    );
    if (!rows[0]) throw notFound('Contrat introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'contrat', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.patch(
  '/:id/statut',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const statut = req.body?.statut;
    if (!['actif', 'expire', 'resilie', 'renouvele'].includes(statut)) throw badRequest('Statut invalide');
    const { rows } = await query(
      `UPDATE rh_contrats SET statut = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id, statut]
    );
    if (!rows[0]) throw notFound('Contrat introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'contrat', entityId: rows[0].id, details: { statut }, ip: req.ip });
    res.json(rows[0]);
  })
);

router.patch(
  '/:id/signature',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const signe = Boolean(req.body?.signe);
    const { rows } = await query(
      `UPDATE rh_contrats SET signe = $2, signe_le = CASE WHEN $2 THEN CURRENT_DATE ELSE NULL END, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id, signe]
    );
    if (!rows[0]) throw notFound('Contrat introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'contrat', entityId: rows[0].id, details: { signe }, ip: req.ip });
    res.json(rows[0]);
  })
);

router.post(
  '/:id/periode-essai/confirmer',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `UPDATE rh_contrats SET periode_essai_statut = 'confirmee', updated_at = now() WHERE id = $1 AND periode_essai_statut = 'en_cours' RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) throw badRequest("Aucune période d'essai en cours sur ce contrat");
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'contrat', entityId: rows[0].id, details: { periode_essai_statut: 'confirmee' }, ip: req.ip });
    res.json(rows[0]);
  })
);

router.post(
  '/:id/periode-essai/rompre',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `UPDATE rh_contrats SET periode_essai_statut = 'rompue', updated_at = now() WHERE id = $1 AND periode_essai_statut = 'en_cours' RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) throw badRequest("Aucune période d'essai en cours sur ce contrat");
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'contrat', entityId: rows[0].id, details: { periode_essai_statut: 'rompue' }, ip: req.ip });
    res.json(rows[0]);
  })
);

router.post(
  '/:id/avenants',
  requirePermission('rh', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = avenantSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (type, nouvelle valeur et date d\'effet requis)');
    const a = parsed.data;
    const estFuture = a.date_effet > new Date().toISOString().slice(0, 10);

    const avenant = await withTransaction(async (client) => {
      const { rows: contratRows } = await client.query('SELECT * FROM rh_contrats WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!contratRows[0]) throw notFound('Contrat introuvable');
      const contrat = contratRows[0];

      const champParType = { salaire: 'salaire_base', poste: 'poste', duree: 'date_fin', lieu: 'site_id' };
      const ancienneValeur = contrat[champParType[a.type_modification]];

      const { rows } = await client.query(
        `INSERT INTO rh_contrats_avenants (contrat_id, type_modification, ancienne_valeur, nouvelle_valeur, date_effet, applique, motif, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [req.params.id, a.type_modification, ancienneValeur ?? null, a.nouvelle_valeur, a.date_effet, !estFuture, a.motif || null, req.user.id]
      );
      if (!estFuture) await appliquerAvenant(client, rows[0]);
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'avenant', entityId: avenant.id, ip: req.ip });
    res.status(201).json(avenant);
  })
);

router.post(
  '/:id/renouveler',
  requirePermission('rh', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = contratSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (type de contrat et date de début requis)');
    const c = parsed.data;
    if (c.type_contrat === 'cdd' && (!c.date_fin || !c.motif)) {
      throw badRequest('Pour un CDD, la date de fin et le motif sont obligatoires');
    }

    if (c.type_contrat === 'cdd') {
      const info = await calculerRenouvellementInfo(pool, req.params.id);
      if (info.limite_atteinte) {
        throw badRequest(
          `Limite légale atteinte (${info.nombre_renouvellements}/${info.limite_renouvellements} renouvellements, ${info.duree_cumulee_mois}/${info.limite_duree_mois} mois cumulés) — proposez une transformation en CDI`
        );
      }
    }

    const nouveau = await withTransaction(async (client) => {
      const { rows: ancienRows } = await client.query('SELECT * FROM rh_contrats WHERE id = $1 FOR UPDATE', [req.params.id]);
      const ancien = ancienRows[0];
      if (!ancien) throw notFound('Contrat introuvable');

      const parametres = await chargerParametres(client);
      const joursEssai = c.type_contrat === 'cdi' ? parametres.periode_essai_jours_cdi : parametres.periode_essai_jours_cdd;
      const periodeEssaiFin = new Date(c.date_debut);
      periodeEssaiFin.setDate(periodeEssaiFin.getDate() + joursEssai);

      const { rows: nouveauRows } = await client.query(
        `INSERT INTO rh_contrats (employe_id, type_contrat, poste, site_id, date_debut, date_fin, motif, salaire_base, notes, periode_essai_fin, periode_essai_statut, contrat_precedent_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'en_cours',$11,$12)
         RETURNING *`,
        [ancien.employe_id, c.type_contrat, c.poste || ancien.poste, c.site_id || ancien.site_id, c.date_debut, c.date_fin || null, c.motif || null, c.salaire_base ?? ancien.salaire_base, c.notes || null, periodeEssaiFin.toISOString().slice(0, 10), ancien.id, req.user.id]
      );

      await client.query(`UPDATE rh_contrats SET statut = 'renouvele', updated_at = now() WHERE id = $1`, [ancien.id]);
      await client.query(
        `UPDATE rh_employes SET type_contrat = $2, salaire_base = $3, updated_at = now() WHERE id = $1`,
        [ancien.employe_id, c.type_contrat, c.salaire_base ?? ancien.salaire_base]
      );

      return nouveauRows[0];
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'contrat', entityId: nouveau.id, details: { renouvelle_depuis: req.params.id }, ip: req.ip });
    res.status(201).json(nouveau);
  })
);

export default router;
