import { Router } from 'express';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { asyncHandler, badRequest, forbidden, notFound } from '../../lib/http.js';
import { courrierLisible, masquerCourrier, peutLireCourrier, sqlCourrierLisible, sqlImputeAMoi, LIBELLE_MASQUE } from './confidentialite.js';
import { hasPermission, requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { notifyRole, notifyUser } from '../../lib/notifications.js';
import { sendCourrierEmail } from '../../lib/mailer.js';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { UPLOAD_DIR, unlink } from '../attachments/storage.js';
import { chargerCourrierLettre, genererAccusePdf, genererLettrePdf, remplirModele, variablesCourrier } from './lettre.js';
import {
  courrierSchema, courrierEnvoiSchema, courrierValidationDecisionSchema, courrierAssignationSchema,
  courrierImputationSchema, imputationTraitementSchema, lettreSchema,
} from './administrative.schemas.js';

const STATUT_ORDER = ['nouveau', 'en_traitement', 'traite'];

const router = Router();
const STAFF_ROLES = ['admin', 'secretaire', 'direction'];

// Courrier confidentiel : toute route /:id (fiche, actions) est refusée à
// qui ne peut pas le lire — voir confidentialite.js.
router.param('id', (req, _res, next, id) => {
  courrierLisible(req.user, id)
    .then((ok) => next(ok ? undefined : forbidden('Courrier confidentiel : accès réservé à la Direction et aux personnes concernées')))
    .catch(next);
});

// Jours de retard d'un courrier non traité dont l'échéance est dépassée
// (NULL sinon) — affiché en badge « En retard » dans la liste et la fiche.
const JOURS_RETARD = `CASE WHEN c.date_echeance < CURRENT_DATE AND c.statut IN ('nouveau','en_traitement')
                          THEN CURRENT_DATE - c.date_echeance END AS jours_retard`;

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    // Hors personnel administratif : ses propres courriers et ceux qui lui
    // sont attribués dans le circuit d'imputation.
    if (!STAFF_ROLES.includes(req.user.role_code)) {
      params.push(req.user.id);
      where.push(`(c.created_by = $${params.length} OR ${sqlImputeAMoi(req.user, params)})`);
    }
    // « Qui me sont attribués » : imputations non traitées de l'utilisateur.
    if (req.query.imputes_a_moi === '1') {
      params.push(req.user.id);
      where.push(`EXISTS (SELECT 1 FROM administrative_courrier_imputations i
                           WHERE i.courrier_id = c.id AND i.a_user_id = $${params.length} AND i.statut <> 'traitee')`);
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
      // L'objet d'un courrier confidentiel illisible n'est pas cherché (sinon
      // la recherche révélerait son contenu).
      const lisible = sqlCourrierLisible(req.user, params);
      params.push(`%${req.query.q}%`);
      where.push(`((c.objet ILIKE $${params.length} AND ${lisible}) OR c.correspondant ILIKE $${params.length})`);
    }
    if (req.query.en_retard === '1') {
      where.push(`c.date_echeance < CURRENT_DATE AND c.statut IN ('nouveau','en_traitement')`);
    }
    const imputeAMoi = sqlImputeAMoi(req.user, params);
    const { rows } = await query(
      `SELECT c.*, a.libelle AS archive_libelle, u.full_name AS traite_par_nom, ag.full_name AS assigne_a_nom,
              cl.nom AS client_nom, ${JOURS_RETARD}, ${imputeAMoi} AS impute_a_moi
         FROM administrative_courrier c
         LEFT JOIN administrative_archives a ON a.id = c.archive_id
         LEFT JOIN users u ON u.id = c.traite_par
         LEFT JOIN users ag ON ag.id = c.assigne_a
         LEFT JOIN commercial_clients cl ON cl.id = c.client_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY c.date_courrier DESC, c.created_at DESC`,
      params
    );
    res.json(rows.map((c) => masquerCourrier(req.user, c)));
  })
);

router.get(
  '/affectation-options',
  requirePermission('administrative', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query(
      `SELECT u.id, u.full_name, u.email
         FROM users u JOIN roles r ON r.id = u.role_id
        WHERE u.is_active = true AND r.code = ANY($1)
        ORDER BY u.full_name`,
      [STAFF_ROLES]
    );
    res.json(rows);
  })
);

// ---- Registre du courrier (arrivée / départ), exportable en Excel ou PDF ----
// Déclaré avant '/:id'. Période optionnelle (du/au, dates de courrier
// incluses) ; sans période : l'année civile en cours.
const REGISTRE_TITRE = { entrant: 'Registre du courrier arrivée', sortant: 'Registre du courrier départ' };

function fr(d) {
  return d ? new Date(d).toLocaleDateString('fr-FR') : '';
}

router.get(
  '/registre',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    if (!STAFF_ROLES.includes(req.user.role_code)) throw notFound('Registre indisponible');
    const sens = req.query.sens;
    if (!['entrant', 'sortant'].includes(sens)) throw badRequest("Paramètre sens requis ('entrant' ou 'sortant')");
    const format = req.query.format === 'pdf' ? 'pdf' : 'xlsx';
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    const annee = new Date().getFullYear();
    const du = isoDate.test(req.query.du || '') ? req.query.du : `${annee}-01-01`;
    const au = isoDate.test(req.query.au || '') ? req.query.au : `${annee}-12-31`;
    if (du > au) throw badRequest('La date de début doit précéder la date de fin');

    const { rows } = await query(
      `SELECT c.numero, c.date_courrier, c.correspondant, c.objet, c.mode_transmission, c.priorite, c.statut,
              c.confidentiel, c.created_by, c.assigne_a,
              c.date_echeance, ag.full_name AS assigne_a_nom, orig.numero AS reponse_a_numero,
              (SELECT string_agg(r.numero, ', ' ORDER BY r.created_at) FROM administrative_courrier r WHERE r.reponse_a = c.id) AS reponses
         FROM administrative_courrier c
         LEFT JOIN users ag ON ag.id = c.assigne_a
         LEFT JOIN administrative_courrier orig ON orig.id = c.reponse_a
        WHERE c.sens = $1 AND c.date_courrier BETWEEN $2 AND $3
        ORDER BY c.date_courrier ASC, c.numero ASC`,
      [sens, du, au]
    );

    const STATUT = { nouveau: 'Nouveau', en_traitement: 'En traitement', traite: 'Traité', archive: 'Archivé' };
    const correspondantLabel = sens === 'entrant' ? 'Expéditeur' : 'Destinataire';
    const lienLabel = sens === 'entrant' ? 'Réponse(s)' : 'En réponse à';
    const lignes = rows.map((r) => ({
      numero: r.numero,
      date: fr(r.date_courrier),
      correspondant: r.correspondant,
      objet: peutLireCourrier(req.user, r) ? r.objet : LIBELLE_MASQUE,
      mode: r.mode_transmission || '',
      priorite: r.priorite === 'urgente' ? 'Urgente' : 'Normale',
      assigne: r.assigne_a_nom || '',
      echeance: fr(r.date_echeance),
      statut: STATUT[r.statut] || r.statut,
      lien: (sens === 'entrant' ? r.reponses : r.reponse_a_numero) || '',
    }));
    const titre = REGISTRE_TITRE[sens];
    const periode = `Du ${fr(du)} au ${fr(au)}`;
    const nomFichier = `registre-courrier-${sens === 'entrant' ? 'arrivee' : 'depart'}-${du}_${au}`;

    await logAudit({ userId: req.user.id, action: 'export', moduleCode: 'administrative', entityType: 'registre_courrier', entityId: sens, details: { du, au, format, lignes: lignes.length }, ip: req.ip });

    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet(sens === 'entrant' ? 'Arrivée' : 'Départ');
      sheet.addRow([titre]).font = { bold: true, size: 14 };
      sheet.addRow([`${periode} — ${lignes.length} courrier(s)`]).font = { italic: true, color: { argb: 'FF555555' } };
      sheet.addRow([]);
      const COLONNES = [
        ['N°', 'numero', 16], ['Date', 'date', 12], [correspondantLabel, 'correspondant', 28], ['Objet', 'objet', 42],
        ['Mode', 'mode', 14], ['Priorité', 'priorite', 10], ['Assigné à', 'assigne', 22], ['Échéance', 'echeance', 12],
        ['Statut', 'statut', 14], [lienLabel, 'lien', 18],
      ];
      const header = sheet.addRow(COLONNES.map(([h]) => h));
      header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      header.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F3A' } }; });
      COLONNES.forEach(([, , w], i) => { sheet.getColumn(i + 1).width = w; });
      for (const l of lignes) {
        const row = sheet.addRow(COLONNES.map(([, k]) => l[k]));
        row.alignment = { vertical: 'top', wrapText: true };
      }
      sheet.views = [{ state: 'frozen', ySplit: 4 }];
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${nomFichier}.xlsx"`);
      await workbook.xlsx.write(res);
      return res.end();
    }

    // PDF paysage, tableau paginé avec en-tête de colonnes répété.
    const { rows: ent } = await query('SELECT * FROM parametres_entreprise WHERE id = 1');
    // bufferPages : permet de revenir sur chaque page à la fin pour la numéroter.
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nomFichier}.pdf"`);
    doc.pipe(res);

    const COLS = [
      ['N°', 'numero', 80], ['Date', 'date', 54], [correspondantLabel, 'correspondant', 110], ['Objet', 'objet', 185],
      ['Mode', 'mode', 55], ['Assigné à', 'assigne', 90], ['Échéance', 'echeance', 56], ['Statut', 'statut', 60],
      [lienLabel, 'lien', 80],
    ];
    const left = 36;
    const tableWidth = COLS.reduce((s, c) => s + c[2], 0);
    const bottomLimit = doc.page.height - 50;

    doc.font('Helvetica-Bold').fontSize(15).text(titre, left, 36);
    doc.font('Helvetica').fontSize(9).fillColor('#555')
      .text(`${ent[0]?.nom_legal || 'Headquarters'} — ${periode} — ${lignes.length} courrier(s)`, left, doc.y + 2);
    doc.fillColor('#000');
    let y = doc.y + 10;

    const drawHeader = () => {
      doc.rect(left, y, tableWidth, 18).fill('#0b1f3a');
      let x = left;
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#fff');
      for (const [h, , w] of COLS) { doc.text(h, x + 3, y + 5, { width: w - 6, lineBreak: false }); x += w; }
      doc.fillColor('#000');
      y += 18;
    };
    drawHeader();

    doc.font('Helvetica').fontSize(8);
    lignes.forEach((l, i) => {
      const heights = COLS.map(([, k, w]) => doc.heightOfString(String(l[k] || ''), { width: w - 6 }));
      const h = Math.max(14, ...heights) + 6;
      if (y + h > bottomLimit) {
        doc.addPage();
        y = 36;
        drawHeader();
        doc.font('Helvetica').fontSize(8);
      }
      if (i % 2 === 1) doc.rect(left, y, tableWidth, h).fill('#f3f5f9').fillColor('#000');
      let x = left;
      for (const [, k, w] of COLS) { doc.text(String(l[k] || ''), x + 3, y + 3, { width: w - 6 }); x += w; }
      y += h;
    });
    if (lignes.length === 0) doc.font('Helvetica-Oblique').fontSize(9).text('Aucun courrier sur la période.', left, y + 8);

    // Pied de page : numéro de page et date d'édition.
    const range = doc.bufferedPageRange();
    for (let p = range.start; p < range.start + range.count; p++) {
      doc.switchToPage(p);
      // Le pied de page est sous la marge basse : sans ceci, pdfkit
      // ouvrirait une page supplémentaire pour l'écrire.
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(7).fillColor('#888')
        .text(`Édité le ${fr(new Date())} — page ${p + 1}/${range.count}`, left, doc.page.height - 30, { width: tableWidth, align: 'right', lineBreak: false });
    }
    doc.end();
  })
);

router.get(
  '/:id',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT c.*, a.libelle AS archive_libelle, u.full_name AS traite_par_nom, v.full_name AS valide_par_nom,
              ag.full_name AS assigne_a_nom, orig.numero AS reponse_a_numero, orig.objet AS reponse_a_objet,
              cl.nom AS client_nom, cl.email AS client_email, ${JOURS_RETARD}
         FROM administrative_courrier c
         LEFT JOIN administrative_archives a ON a.id = c.archive_id
         LEFT JOIN users u ON u.id = c.traite_par
         LEFT JOIN users v ON v.id = c.valide_par
         LEFT JOIN users ag ON ag.id = c.assigne_a
         LEFT JOIN administrative_courrier orig ON orig.id = c.reponse_a
         LEFT JOIN commercial_clients cl ON cl.id = c.client_id
        WHERE c.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Courrier introuvable');

    // Ouverture par un destinataire du circuit : ses attributions en attente
    // passent à « vue ».
    const { rows: mesImputations } = await query(
      `UPDATE administrative_courrier_imputations
          SET statut = CASE WHEN statut = 'en_attente' THEN 'vue' ELSE statut END,
              vue_le = COALESCE(vue_le, now())
        WHERE courrier_id = $1 AND a_user_id = $2 RETURNING id`,
      [req.params.id, req.user.id]
    );
    if (!STAFF_ROLES.includes(req.user.role_code) && rows[0].created_by !== req.user.id && mesImputations.length === 0) {
      throw notFound('Courrier introuvable');
    }
    const imputations = await listerImputations(req.params.id);
    res.json({ ...rows[0], imputations });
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
        `INSERT INTO administrative_courrier
           (sens, objet, correspondant, date_courrier, mode_transmission, traite_par, observations, created_by, priorite, date_echeance, assigne_a, client_id, confidentiel)
         VALUES ($1,$2,$3,COALESCE($4, CURRENT_DATE),$5,$6,$7,$6,COALESCE($8,'normale'),$9,$10,$11,$12)
         RETURNING *`,
        [
          c.sens, c.objet, c.correspondant, c.date_courrier || null, c.mode_transmission || null,
          req.user.id, c.observations || null, c.priorite || null, c.date_echeance || null, c.assigne_a || null,
          c.client_id || null, c.confidentiel === true,
        ]
      );
      if (isSelfService) {
        await notifyRole(client, {
          roleCode: 'secretaire',
          titre: 'Nouveau courrier à traiter',
          message: `${req.user.full_name || 'Un employé'} a soumis un courrier : ${rows[0].confidentiel ? LIBELLE_MASQUE.toLowerCase() : rows[0].objet}.`,
          moduleCode: 'administrative',
          entityType: 'courrier',
          entityId: rows[0].id,
        });
      }
      if (rows[0].assigne_a && rows[0].assigne_a !== req.user.id) {
        await notifyUser(client, {
          userId: rows[0].assigne_a,
          titre: 'Courrier à traiter',
          message: `${req.user.full_name || 'Un collaborateur'} vous a assigné le courrier « ${rows[0].objet} » (${rows[0].numero}).`,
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
         observations = COALESCE($6, observations), priorite = COALESCE($7, priorite),
         date_echeance = COALESCE($8, date_echeance), client_id = COALESCE($9, client_id),
         confidentiel = COALESCE($10, confidentiel), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, c.objet, c.correspondant, c.date_courrier, c.mode_transmission, c.observations, c.priorite, c.date_echeance, c.client_id,
        typeof c.confidentiel === 'boolean' ? c.confidentiel : null]
    );
    if (!rows[0]) throw notFound('Courrier introuvable');
    await logAudit({
      userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: rows[0].id,
      details: typeof c.confidentiel === 'boolean' ? { confidentiel: c.confidentiel } : undefined, ip: req.ip,
    });
    res.json(rows[0]);
  })
);

router.post(
  '/:id/assigner',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = courrierAssignationSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('assigne_a invalide');
    const { assigne_a } = parsed.data;

    const courrier = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE administrative_courrier SET assigne_a = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [req.params.id, assigne_a]
      );
      if (!rows[0]) throw notFound('Courrier introuvable');
      if (assigne_a && assigne_a !== req.user.id) {
        await notifyUser(client, {
          userId: assigne_a,
          titre: 'Courrier à traiter',
          message: `${req.user.full_name || 'Un collaborateur'} vous a assigné le courrier « ${rows[0].objet} » (${rows[0].numero}).`,
          moduleCode: 'administrative',
          entityType: 'courrier',
          entityId: rows[0].id,
        });
      }
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: courrier.id, details: { assigne_a }, ip: req.ip });
    res.json(courrier);
  })
);

router.post(
  '/:id/repondre',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const courrier = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM administrative_courrier WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw notFound('Courrier introuvable');
      if (rows[0].sens !== 'entrant') throw badRequest('Seul un courrier entrant peut déclencher une réponse');
      const original = rows[0];

      const { rows: created } = await client.query(
        `INSERT INTO administrative_courrier (sens, objet, correspondant, reponse_a, traite_par, created_by, confidentiel)
         VALUES ('sortant', $1, $2, $3, $4, $4, $5)
         RETURNING *`,
        [`Re: ${original.objet}`, original.correspondant, original.id, req.user.id, original.confidentiel]
      );
      return created[0];
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'courrier', entityId: courrier.id, details: { reponse_a: req.params.id }, ip: req.ip });
    res.status(201).json(courrier);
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
  '/:id/soumettre-validation',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const courrier = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM administrative_courrier WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw notFound('Courrier introuvable');
      if (rows[0].sens !== 'sortant') throw badRequest('Seul un courrier sortant peut être soumis à validation');
      if (rows[0].validation_statut === 'en_attente') throw badRequest('Ce courrier est déjà en attente de validation');

      const { rows: updated } = await client.query(
        `UPDATE administrative_courrier SET validation_statut = 'en_attente', validation_commentaire = NULL, valide_par = NULL, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [req.params.id]
      );

      await notifyRole(client, {
        roleCode: 'direction',
        titre: 'Courrier à valider',
        message: `${req.user.full_name || 'Un collaborateur'} a soumis le courrier « ${updated[0].objet} » (${updated[0].numero}) à validation avant envoi.`,
        moduleCode: 'administrative',
        entityType: 'courrier',
        entityId: updated[0].id,
      });

      return updated[0];
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: courrier.id, details: { validation_statut: 'en_attente' }, ip: req.ip });
    res.json(courrier);
  })
);

router.post(
  '/:id/decider-validation',
  requirePermission('administrative', 'validate'),
  asyncHandler(async (req, res) => {
    const parsed = courrierValidationDecisionSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("La décision doit être 'validee' ou 'rejetee'");
    const { decision, commentaire } = parsed.data;

    const courrier = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM administrative_courrier WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw notFound('Courrier introuvable');
      if (rows[0].validation_statut !== 'en_attente') throw badRequest('Aucune demande de validation en attente pour ce courrier');

      const { rows: updated } = await client.query(
        `UPDATE administrative_courrier SET validation_statut = $2, validation_commentaire = $3, valide_par = $4, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [req.params.id, decision, commentaire || null, req.user.id]
      );

      if (updated[0].created_by && updated[0].created_by !== req.user.id) {
        await notifyUser(client, {
          userId: updated[0].created_by,
          titre: decision === 'validee' ? 'Courrier validé' : 'Courrier refusé',
          message: decision === 'validee'
            ? `Le courrier « ${updated[0].objet} » (${updated[0].numero}) a été validé et peut être envoyé.`
            : `Le courrier « ${updated[0].objet} » (${updated[0].numero}) a été refusé${commentaire ? ` : ${commentaire}` : '.'}`,
          moduleCode: 'administrative',
          entityType: 'courrier',
          entityId: updated[0].id,
          critique: decision === 'rejetee',
        });
      }

      return updated[0];
    });

    await logAudit({ userId: req.user.id, action: decision === 'validee' ? 'validate' : 'reject', moduleCode: 'administrative', entityType: 'courrier', entityId: courrier.id, details: { commentaire }, ip: req.ip });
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
    if (courrier.validation_statut !== 'validee') {
      throw badRequest("Ce courrier doit d'abord être validé avant d'être envoyé");
    }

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

// ---- Accusé de réception (courrier entrant) ----
router.get(
  '/:id/accuse-reception',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query('SELECT sens, numero FROM administrative_courrier WHERE id = $1', [req.params.id]);
    if (!rows[0]) throw notFound('Courrier introuvable');
    if (rows[0].sens !== 'entrant') throw badRequest("L'accusé de réception concerne les courriers entrants");
    if (!STAFF_ROLES.includes(req.user.role_code)) throw forbidden('Accusé de réception réservé au personnel administratif');
    const pdf = await genererAccusePdf(req.params.id);
    await logAudit({ userId: req.user.id, action: 'export', moduleCode: 'administrative', entityType: 'courrier', entityId: req.params.id, details: { accuse_reception: true }, ip: req.ip });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="accuse-reception-${rows[0].numero}.pdf"`);
    res.send(pdf);
  })
);

// ---- Rédaction de la lettre (courrier sortant) ----

async function chargerSortant(id, options) {
  const data = await chargerCourrierLettre(id, options);
  if (!data) throw notFound('Courrier introuvable');
  if (data.courrier.sens !== 'sortant') throw badRequest('La rédaction de lettre concerne les courriers sortants');
  return data;
}

// Applique un modèle : renvoie l'objet et le corps remplis (non enregistrés),
// pour relecture dans l'éditeur.
router.post(
  '/:id/lettre/modele',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const repId = /^[0-9a-f-]{36}$/i.test(req.body?.representation_id || '') ? req.body.representation_id : undefined;
    const data = await chargerSortant(req.params.id, { representationId: repId });
    const { rows } = await query('SELECT * FROM administrative_modeles_lettres WHERE id = $1 AND actif = true', [req.body?.modele_id]);
    if (!rows[0]) throw badRequest('Modèle introuvable ou désactivé');
    let signataire = null;
    if (req.body?.signataire_id) {
      const { rows: u } = await query('SELECT full_name FROM users WHERE id = $1', [req.body.signataire_id]);
      signataire = u[0]?.full_name ?? null;
    }
    const vars = variablesCourrier(data, {
      signataire: signataire ?? undefined,
      signataire_titre: req.body?.signataire_titre ?? undefined,
    });
    res.json({
      modele_id: rows[0].id,
      objet: rows[0].objet ? remplirModele(rows[0].objet, vars) : null,
      corps: remplirModele(rows[0].corps, vars),
    });
  })
);

router.patch(
  '/:id/lettre',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    await chargerSortant(req.params.id);
    const parsed = lettreSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs de la lettre invalides');
    const l = parsed.data;
    const { rows } = await query(
      `UPDATE administrative_courrier SET
         lettre_corps = $2, objet = COALESCE($3, objet), lettre_modele_id = COALESCE($4, lettre_modele_id),
         lettre_representation_id = $5, lettre_signataire_id = $6, lettre_signataire_titre = $7,
         lettre_lieu = $8, lettre_v_ref = $9, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, l.corps ?? null, l.objet ?? null, l.modele_id ?? null, l.representation_id ?? null,
        l.signataire_id ?? null, l.signataire_titre || null, l.lieu || null, l.v_ref || null]
    );
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: req.params.id, details: { lettre: true }, ip: req.ip });
    res.json(rows[0]);
  })
);

// Aperçu PDF de la lettre enregistrée.
router.get(
  '/:id/lettre/pdf',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const data = await chargerSortant(req.params.id);
    if (!data.courrier.lettre_corps?.trim()) throw badRequest("La lettre n'est pas encore rédigée");
    const pdf = await genererLettrePdf(data);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="lettre-${data.courrier.numero}.pdf"`);
    res.send(pdf);
  })
);

// Joint le PDF de la lettre aux pièces jointes du courrier (remplace la
// version précédente) : il part ainsi avec l'envoi par e-mail.
router.post(
  '/:id/lettre/joindre',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const data = await chargerSortant(req.params.id);
    if (!data.courrier.lettre_corps?.trim()) throw badRequest("La lettre n'est pas encore rédigée");
    const pdf = await genererLettrePdf(data);
    const nomFichier = `${randomUUID()}.pdf`;
    await writeFile(join(UPLOAD_DIR, nomFichier), pdf);

    const anciennes = await withTransaction(async (client) => {
      const { rows: old } = await client.query(
        `DELETE FROM pieces_jointes WHERE module_code = 'administrative' AND entity_type = 'courrier'
           AND entity_id = $1 AND categorie = 'lettre' RETURNING chemin_stockage`,
        [String(req.params.id)]
      );
      await client.query(
        `INSERT INTO pieces_jointes (module_code, entity_type, entity_id, nom_original, chemin_stockage, type_mime, taille_octets, uploaded_by, categorie)
         VALUES ('administrative','courrier',$1,$2,$3,'application/pdf',$4,$5,'lettre')`,
        [String(req.params.id), `Lettre ${data.courrier.numero}.pdf`, nomFichier, pdf.length, req.user.id]
      );
      return old;
    });
    await Promise.all(anciennes.map((o) => unlink(join(UPLOAD_DIR, o.chemin_stockage)).catch(() => {})));
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: req.params.id, details: { lettre_jointe: true }, ip: req.ip });
    res.status(201).json({ jointe: true, remplacee: anciennes.length > 0 });
  })
);

// ---- Circuit d'attribution (imputation) ----

export const CONSIGNES = {
  suite_a_donner: 'Pour suite à donner',
  avis: 'Pour avis',
  signature: 'Pour signature',
  information: 'Pour information',
  classement: 'Pour classement',
};

async function listerImputations(courrierId) {
  const { rows } = await query(
    `SELECT i.*, de.full_name AS de_nom, a.full_name AS a_nom, e.nom AS a_entite_nom
       FROM administrative_courrier_imputations i
       LEFT JOIN users de ON de.id = i.de_user_id
       LEFT JOIN users a ON a.id = i.a_user_id
       LEFT JOIN rh_entites e ON e.id = i.a_entite_id
      WHERE i.courrier_id = $1
      ORDER BY i.created_at ASC, (i.role = 'principal') DESC, a.full_name ASC`,
    [courrierId]
  );
  return rows;
}

/** Destinataire réel d'une attribution à un service : le compte de son
 * responsable (rh_entites.responsable_id → employé → compte). */
async function responsableDuService(client, entiteId) {
  const { rows } = await client.query(
    `SELECT e.nom, emp.user_id FROM rh_entites e
       LEFT JOIN rh_employes emp ON emp.id = e.responsable_id
      WHERE e.id = $1`,
    [entiteId]
  );
  if (!rows[0]) throw badRequest('Service introuvable');
  if (!rows[0].user_id) throw badRequest(`Le service « ${rows[0].nom} » n'a pas de responsable avec un compte : attribuez le courrier à une personne`);
  return rows[0].user_id;
}

// Personnes et services auxquels un courrier peut être attribué.
router.get(
  '/imputation/options',
  requirePermission('administrative', 'read'),
  asyncHandler(async (_req, res) => {
    const [{ rows: personnes }, { rows: services }] = await Promise.all([
      query(`SELECT u.id, u.full_name FROM users u WHERE u.is_active = true ORDER BY u.full_name`),
      query(`SELECT e.id, e.nom, e.type, emp.user_id AS responsable_user_id, ru.full_name AS responsable_nom
               FROM rh_entites e
               LEFT JOIN rh_employes emp ON emp.id = e.responsable_id
               LEFT JOIN users ru ON ru.id = emp.user_id
              WHERE e.is_active = true ORDER BY e.type, e.nom`),
    ]);
    res.json({ personnes, services, consignes: Object.entries(CONSIGNES).map(([code, label]) => ({ code, label })) });
  })
);

// Attribuer un courrier : un responsable principal et/ou des copies, avec
// une consigne. Réservé à la Direction (droit validate) et au secrétariat
// (droit update).
router.post(
  '/:id/imputations',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    if (!(await hasPermission(req, 'administrative', 'validate')) && !(await hasPermission(req, 'administrative', 'update'))) {
      throw forbidden('Attribution réservée à la Direction et au secrétariat');
    }
    const parsed = courrierImputationSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Indiquez une consigne et au moins un destinataire');
    const d = parsed.data;

    const creees = await withTransaction(async (client) => {
      const { rows: courriers } = await client.query('SELECT * FROM administrative_courrier WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!courriers[0]) throw notFound('Courrier introuvable');
      const courrier = courriers[0];

      const cibles = [];
      if (d.principal) cibles.push({ ...d.principal, role: 'principal' });
      for (const c of d.copies || []) cibles.push({ ...c, role: 'copie' });
      if (cibles.filter((c) => c.role === 'principal').length > 1) throw badRequest('Un seul responsable principal');

      const out = [];
      const dejaVus = new Set();
      for (const c of cibles) {
        const userId = c.user_id || (await responsableDuService(client, c.entite_id));
        if (dejaVus.has(userId)) continue;
        dejaVus.add(userId);
        const consigne = c.role === 'copie' ? (d.consigne_copies || 'information') : d.consigne;
        const { rows } = await client.query(
          `INSERT INTO administrative_courrier_imputations
             (courrier_id, de_user_id, a_user_id, a_entite_id, role, consigne, instructions, echeance)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [courrier.id, req.user.id, userId, c.entite_id || null, c.role, consigne, d.instructions || null, d.echeance || null]
        );
        out.push(rows[0]);
        const objet = courrier.confidentiel ? 'un courrier confidentiel' : `« ${courrier.objet} »`;
        await notifyUser(client, {
          userId,
          titre: c.role === 'principal' ? 'Courrier qui vous est attribué' : 'Courrier pour information',
          message: `${req.user.full_name || 'La Direction'} vous transmet ${objet} (${courrier.numero}) — ${CONSIGNES[consigne].toLowerCase()}${d.echeance ? `, échéance le ${new Date(d.echeance).toLocaleDateString('fr-FR')}` : ''}.`,
          moduleCode: 'administrative',
          entityType: 'courrier',
          entityId: courrier.id,
          critique: courrier.priorite === 'urgente' && c.role === 'principal',
        });
      }

      // Le responsable principal devient la personne assignée du courrier
      // (relances d'échéance, filtres), et l'échéance est reportée.
      const principal = out.find((i) => i.role === 'principal');
      if (principal) {
        await client.query(
          `UPDATE administrative_courrier
              SET assigne_a = $2, date_echeance = COALESCE($3, date_echeance),
                  statut = CASE WHEN statut = 'nouveau' THEN 'en_traitement' ELSE statut END, updated_at = now()
            WHERE id = $1`,
          [courrier.id, principal.a_user_id, d.echeance || null]
        );
      }
      return out;
    });

    await logAudit({
      userId: req.user.id, action: 'assign', moduleCode: 'administrative', entityType: 'courrier', entityId: req.params.id,
      details: { imputations: creees.map((i) => ({ a: i.a_user_id, role: i.role, consigne: i.consigne })) }, ip: req.ip,
    });
    res.status(201).json(await listerImputations(req.params.id));
  })
);

// Le destinataire d'une attribution la marque traitée, avec un compte rendu.
router.post(
  '/imputations/:imputationId/traiter',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const parsed = imputationTraitementSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Rédigez un compte rendu (au moins quelques mots)');

    const imputation = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT i.*, c.numero, c.objet, c.confidentiel FROM administrative_courrier_imputations i
           JOIN administrative_courrier c ON c.id = i.courrier_id
          WHERE i.id = $1 FOR UPDATE OF i`,
        [req.params.imputationId]
      );
      if (!rows[0]) throw notFound('Attribution introuvable');
      if (rows[0].a_user_id !== req.user.id) throw forbidden('Seule la personne destinataire peut traiter cette attribution');
      if (rows[0].statut === 'traitee') throw badRequest('Cette attribution est déjà traitée');

      const { rows: updated } = await client.query(
        `UPDATE administrative_courrier_imputations
            SET statut = 'traitee', traitee_le = now(), vue_le = COALESCE(vue_le, now()), compte_rendu = $2
          WHERE id = $1 RETURNING *`,
        [rows[0].id, parsed.data.compte_rendu]
      );
      if (rows[0].de_user_id && rows[0].de_user_id !== req.user.id) {
        await notifyUser(client, {
          userId: rows[0].de_user_id,
          titre: 'Attribution traitée',
          message: `${req.user.full_name || 'Le destinataire'} a traité le courrier ${rows[0].numero}${rows[0].confidentiel ? '' : ` « ${rows[0].objet} »`} : ${parsed.data.compte_rendu.slice(0, 140)}`,
          moduleCode: 'administrative',
          entityType: 'courrier',
          entityId: rows[0].courrier_id,
        });
      }
      return updated[0];
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'courrier', entityId: imputation.courrier_id, details: { imputation_traitee: imputation.id }, ip: req.ip });
    res.json(imputation);
  })
);

export default router;
