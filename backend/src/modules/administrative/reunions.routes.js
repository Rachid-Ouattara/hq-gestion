import { Router } from 'express';
import { asyncHandler, badRequest, forbidden, notFound } from '../../lib/http.js';
import { hasPermission, requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { notifyUser } from '../../lib/notifications.js';
import { drawLetterhead, newDocument } from '../../lib/pdf/documentPdf.js';
import { actionReunionSchema, actionReunionMajSchema, compteRenduSchema } from './administrative.schemas.js';

// Comptes rendus de réunion et actions décidées. Monté sur /administrative/agenda
// AVANT agenda.routes.js, pour que /actions ne soit pas pris pour un :id.
const router = Router();
const STAFF_ROLES = ['admin', 'secretaire', 'direction'];
const isStaff = (user) => STAFF_ROLES.includes(user.role_code);

export const ACTION_STATUT = { a_faire: 'À faire', en_cours: 'En cours', faite: 'Faite', abandonnee: 'Abandonnée' };

const ACTIONS_SELECT = `
  SELECT ac.*, r.full_name AS responsable_nom, a.titre AS reunion_titre, a.date_debut AS reunion_date,
         CASE WHEN ac.echeance < CURRENT_DATE AND ac.statut IN ('a_faire','en_cours')
              THEN CURRENT_DATE - ac.echeance END AS jours_retard
    FROM administrative_reunion_actions ac
    JOIN users r ON r.id = ac.responsable_id
    JOIN administrative_agenda a ON a.id = ac.agenda_id`;

async function chargerReunion(id) {
  const { rows } = await query(
    `SELECT a.*, u.full_name AS compte_rendu_par_nom,
            COALESCE((SELECT json_agg(json_build_object('id', p.id, 'full_name', p.full_name) ORDER BY p.full_name)
                        FROM administrative_agenda_participants ap JOIN users p ON p.id = ap.user_id
                       WHERE ap.agenda_id = a.id), '[]') AS participants_internes
       FROM administrative_agenda a LEFT JOIN users u ON u.id = a.compte_rendu_par
      WHERE a.id = $1`,
    [id]
  );
  if (!rows[0]) throw notFound('Réunion introuvable');
  const { rows: actions } = await query(`${ACTIONS_SELECT} WHERE ac.agenda_id = $1 ORDER BY ac.created_at`, [id]);
  return { ...rows[0], actions };
}

/** Hors personnel administratif : accès si l'on participe à la réunion ou
 * si l'on y porte une action. */
async function verifierAcces(user, reunion) {
  if (isStaff(user)) return;
  const participe = reunion.participants_internes.some((p) => p.id === user.id);
  const porteAction = reunion.actions.some((a) => a.responsable_id === user.id);
  if (!participe && !porteAction) throw notFound('Réunion introuvable');
}

// Actions : toutes (personnel) ou les miennes ; filtres statut / en retard.
router.get(
  '/actions',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (!isStaff(req.user) || req.query.mine === '1') {
      params.push(req.user.id);
      where.push(`ac.responsable_id = $${params.length}`);
    }
    if (req.query.statut === 'ouvertes') where.push(`ac.statut IN ('a_faire','en_cours')`);
    else if (ACTION_STATUT[req.query.statut]) {
      params.push(req.query.statut);
      where.push(`ac.statut = $${params.length}`);
    }
    if (req.query.en_retard === '1') where.push(`ac.echeance < CURRENT_DATE AND ac.statut IN ('a_faire','en_cours')`);
    const { rows } = await query(
      `${ACTIONS_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY (ac.statut IN ('faite','abandonnee')), ac.echeance NULLS LAST, ac.created_at`,
      params
    );
    res.json(rows);
  })
);

// Avancement d'une action : son responsable, ou le secrétariat.
router.patch(
  '/actions/:actionId',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const parsed = actionReunionMajSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const m = parsed.data;
    const { rows: cur } = await query(`${ACTIONS_SELECT} WHERE ac.id = $1`, [req.params.actionId]);
    if (!cur[0]) throw notFound('Action introuvable');
    const gestionnaire = await hasPermission(req, 'administrative', 'update');
    if (cur[0].responsable_id !== req.user.id && !gestionnaire) throw forbidden('Seul le responsable de l’action ou le secrétariat peut la mettre à jour');
    if ((m.responsable_id || m.libelle || m.echeance !== undefined) && !gestionnaire) {
      throw forbidden('Seul le secrétariat peut modifier le libellé, le responsable ou l’échéance');
    }

    const action = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE administrative_reunion_actions SET
           statut = COALESCE($2, statut), commentaire = COALESCE($3, commentaire),
           libelle = COALESCE($4, libelle), responsable_id = COALESCE($5, responsable_id),
           echeance = CASE WHEN $6::boolean THEN $7::date ELSE echeance END,
           faite_le = CASE WHEN COALESCE($2, statut) = 'faite' THEN COALESCE(faite_le, now()) ELSE NULL END,
           updated_at = now()
         WHERE id = $1 RETURNING *`,
        [req.params.actionId, m.statut ?? null, m.commentaire ?? null, m.libelle ?? null, m.responsable_id ?? null,
          m.echeance !== undefined, m.echeance || null]
      );
      // Prévenir le nouveau responsable, ou l'auteur quand le responsable termine.
      if (m.responsable_id && m.responsable_id !== cur[0].responsable_id) {
        await notifyUser(client, {
          userId: m.responsable_id, titre: 'Action de réunion qui vous est confiée',
          message: `${cur[0].reunion_titre} : ${rows[0].libelle}`, moduleCode: 'administrative', entityType: 'reunion', entityId: cur[0].agenda_id,
        });
      }
      if (m.statut === 'faite' && cur[0].statut !== 'faite' && cur[0].created_by && cur[0].created_by !== req.user.id) {
        await notifyUser(client, {
          userId: cur[0].created_by, titre: 'Action de réunion réalisée',
          message: `${cur[0].responsable_nom} : ${rows[0].libelle}${m.commentaire ? ` — ${m.commentaire}` : ''}`,
          moduleCode: 'administrative', entityType: 'reunion', entityId: cur[0].agenda_id,
        });
      }
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'reunion_action', entityId: action.id, details: { statut: m.statut }, ip: req.ip });
    res.json(action);
  })
);

// Réunion : rendez-vous + compte rendu + actions.
router.get(
  '/:id/reunion',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const reunion = await chargerReunion(req.params.id);
    await verifierAcces(req.user, reunion);
    res.json(reunion);
  })
);

router.patch(
  '/:id/compte-rendu',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = compteRenduSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Compte rendu invalide');
    const { rows } = await query(
      `UPDATE administrative_agenda SET compte_rendu = $2, compte_rendu_par = $3, compte_rendu_le = now(), updated_at = now()
        WHERE id = $1 RETURNING id`,
      [req.params.id, parsed.data.compte_rendu, req.user.id]
    );
    if (!rows[0]) throw notFound('Réunion introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'reunion', entityId: req.params.id, details: { compte_rendu: true }, ip: req.ip });
    res.json(await chargerReunion(req.params.id));
  })
);

// Diffusion : participants internes et responsables d'actions sont notifiés.
router.post(
  '/:id/compte-rendu/diffuser',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const reunion = await chargerReunion(req.params.id);
    if (!reunion.compte_rendu?.trim()) throw badRequest("Rédigez d'abord le compte rendu");
    const destinataires = new Set([...reunion.participants_internes.map((p) => p.id), ...reunion.actions.map((a) => a.responsable_id)]);
    destinataires.delete(req.user.id);
    await withTransaction(async (client) => {
      await client.query('UPDATE administrative_agenda SET compte_rendu_diffuse_le = now() WHERE id = $1', [reunion.id]);
      for (const userId of destinataires) {
        const mesActions = reunion.actions.filter((a) => a.responsable_id === userId && ['a_faire', 'en_cours'].includes(a.statut)).length;
        await notifyUser(client, {
          userId,
          titre: 'Compte rendu de réunion',
          message: `${reunion.titre} du ${new Date(reunion.date_debut).toLocaleDateString('fr-FR')}${mesActions ? ` — ${mesActions} action${mesActions > 1 ? 's' : ''} vous concerne${mesActions > 1 ? 'nt' : ''}` : ''}`,
          moduleCode: 'administrative', entityType: 'reunion', entityId: reunion.id,
        });
      }
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'reunion', entityId: reunion.id, details: { diffusion: destinataires.size }, ip: req.ip });
    res.json({ diffuse_a: destinataires.size });
  })
);

router.post(
  '/:id/actions',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = actionReunionSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Indiquez l’action et son responsable');
    const a = parsed.data;
    const action = await withTransaction(async (client) => {
      const { rows: reu } = await client.query('SELECT titre FROM administrative_agenda WHERE id = $1', [req.params.id]);
      if (!reu[0]) throw notFound('Réunion introuvable');
      const { rows } = await client.query(
        `INSERT INTO administrative_reunion_actions (agenda_id, libelle, responsable_id, echeance, created_by)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [req.params.id, a.libelle, a.responsable_id, a.echeance || null, req.user.id]
      );
      if (a.responsable_id !== req.user.id) {
        await notifyUser(client, {
          userId: a.responsable_id, titre: 'Action de réunion qui vous est confiée',
          message: `${reu[0].titre} : ${a.libelle}${a.echeance ? ` (pour le ${new Date(a.echeance).toLocaleDateString('fr-FR')})` : ''}`,
          moduleCode: 'administrative', entityType: 'reunion', entityId: req.params.id,
        });
      }
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'reunion_action', entityId: action.id, ip: req.ip });
    res.status(201).json(action);
  })
);

// PDF du compte rendu (en-tête, informations, texte, tableau des actions).
router.get(
  '/:id/compte-rendu/pdf',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const r = await chargerReunion(req.params.id);
    await verifierAcces(req.user, r);
    if (!r.compte_rendu?.trim()) throw badRequest("Le compte rendu n'est pas encore rédigé");
    const { rows: rep } = await query('SELECT * FROM parametres_representations WHERE est_defaut = true LIMIT 1');
    const entete = rep[0] || (await query('SELECT * FROM parametres_entreprise WHERE id = 1')).rows[0] || {};

    const doc = newDocument();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="compte-rendu-${new Date(r.date_debut).toISOString().slice(0, 10)}.pdf"`);
    doc.pipe(res);
    drawLetterhead(doc, entete, { titre: 'COMPTE RENDU', numero: r.titre, date: new Date(r.date_debut).toLocaleDateString('fr-FR', { dateStyle: 'full' }) });

    const infos = [
      ['Lieu', r.lieu],
      ['Participants', [...r.participants_internes.map((p) => p.full_name), r.participants].filter(Boolean).join(', ')],
      ['Rédigé par', r.compte_rendu_par_nom],
    ].filter(([, v]) => v);
    for (const [label, valeur] of infos) {
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#555').text(label, 50, y, { width: 90 });
      doc.font('Helvetica').fontSize(10).fillColor('#000').text(valeur, 140, y, { width: 405 });
      doc.moveDown(0.4);
    }
    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(11).fillColor('#111');
    for (const p of r.compte_rendu.trim().split(/\n{2,}/)) {
      doc.text(p.trim(), 50, doc.y, { width: 495, align: 'justify', lineGap: 2 });
      doc.moveDown(0.7);
    }

    if (r.actions.length) {
      doc.moveDown(0.5);
      doc.font('Helvetica-Bold').fontSize(12).text('Actions décidées', 50, doc.y);
      doc.moveDown(0.4);
      const cols = [['Action', 245], ['Responsable', 110], ['Échéance', 70], ['Statut', 70]];
      const entetes = () => {
        let x = 50; const y = doc.y;
        doc.rect(50, y, 495, 16).fill('#0b1f3a');
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#fff');
        for (const [h, w] of cols) { doc.text(h, x + 3, y + 4, { width: w - 6, lineBreak: false }); x += w; }
        doc.fillColor('#000'); doc.y = y + 16;
      };
      entetes();
      doc.font('Helvetica').fontSize(9);
      for (const a of r.actions) {
        const vals = [a.libelle, a.responsable_nom, a.echeance ? new Date(a.echeance).toLocaleDateString('fr-FR') : '—', ACTION_STATUT[a.statut]];
        const h = Math.max(14, ...vals.map((v, i) => doc.heightOfString(v, { width: cols[i][1] - 6 }))) + 6;
        if (doc.y + h > doc.page.height - 60) { doc.addPage(); entetes(); doc.font('Helvetica').fontSize(9); }
        const y = doc.y; let x = 50;
        vals.forEach((v, i) => { doc.text(v, x + 3, y + 3, { width: cols[i][1] - 6 }); x += cols[i][1]; });
        doc.moveTo(50, y + h).lineTo(545, y + h).strokeColor('#e5e7eb').stroke();
        doc.y = y + h;
      }
    }
    doc.end();
  })
);

export default router;
