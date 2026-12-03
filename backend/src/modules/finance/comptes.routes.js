import { Router } from 'express';
import ExcelJS from 'exceljs';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { uploadMemory } from '../attachments/storage.js';
import { compteSchema, ACTIVITES, DEPENSE_CATEGORIES } from './finance.schemas.js';
import { getMouvements, adjustCompteSolde } from './finance.service.js';

const router = Router();

router.get(
  '/',
  requirePermission('finance', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.type) {
      params.push(req.query.type);
      where.push(`type = $${params.length}`);
    }
    if (req.query.is_active !== undefined) {
      params.push(req.query.is_active === 'true');
      where.push(`is_active = $${params.length}`);
    }
    const { rows } = await query(
      `SELECT * FROM finance_comptes
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY code ASC`,
      params
    );
    res.json(rows);
  })
);

router.get(
  '/:id',
  requirePermission('finance', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query('SELECT * FROM finance_comptes WHERE id = $1', [req.params.id]);
    if (!rows[0]) throw notFound('Compte introuvable');
    res.json(rows[0]);
  })
);

router.post(
  '/',
  requirePermission('finance', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = compteSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (code, libellé et type requis)');
    const c = parsed.data;
    const { rows } = await query(
      `INSERT INTO finance_comptes (code, libelle, type, type_tresorerie, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [c.code, c.libelle, c.type, c.type_tresorerie || null, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'finance', entityType: 'compte', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requirePermission('finance', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = compteSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const c = parsed.data;
    const { rows } = await query(
      `UPDATE finance_comptes SET
         code = COALESCE($2, code), libelle = COALESCE($3, libelle), type = COALESCE($4, type),
         type_tresorerie = COALESCE($5, type_tresorerie), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, c.code, c.libelle, c.type, c.type_tresorerie]
    );
    if (!rows[0]) throw notFound('Compte introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'finance', entityType: 'compte', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.patch(
  '/:id/statut',
  requirePermission('finance', 'update'),
  asyncHandler(async (req, res) => {
    const active = Boolean(req.body?.is_active);
    const { rows } = await query(
      `UPDATE finance_comptes SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id, active]
    );
    if (!rows[0]) throw notFound('Compte introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'finance', entityType: 'compte', entityId: rows[0].id, details: { is_active: active }, ip: req.ip });
    res.json(rows[0]);
  })
);

// Lignes attendues du fichier d'import (ligne 1 = en-tête, ignorée) :
// Date | Type (Encaissement/Décaissement) | Libellé | Montant | Activité (optionnel) | Catégorie (optionnel)
function parseLigneImport(row, rowNumber) {
  const erreurs = [];
  const dateCell = row.getCell(1).value;
  const typeCell = row.getCell(2).value;
  const libelleCell = row.getCell(3).value;
  const montantCell = row.getCell(4).value;
  const activiteCell = row.getCell(5).value;
  const categorieCell = row.getCell(6).value;

  let date = null;
  if (dateCell instanceof Date) {
    date = dateCell.toISOString().slice(0, 10);
  } else if (typeof dateCell === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateCell.trim())) {
    date = dateCell.trim().slice(0, 10);
  } else {
    erreurs.push('Date invalide ou manquante (format attendu AAAA-MM-JJ)');
  }

  const typeRaw = String(typeCell || '').trim().toLowerCase();
  let type = null;
  if (typeRaw.startsWith('enc')) type = 'encaissement';
  else if (typeRaw.startsWith('dec') || typeRaw.startsWith('déc')) type = 'decaissement';
  else erreurs.push('Type doit être "Encaissement" ou "Décaissement"');

  const libelle = String(libelleCell ?? '').trim();
  if (!libelle) erreurs.push('Libellé manquant');

  const montant = Number(montantCell);
  if (!Number.isFinite(montant) || montant <= 0) erreurs.push('Montant doit être un nombre positif');

  let activite = null;
  let categorie = null;
  if (type === 'encaissement') {
    activite = String(activiteCell ?? '').trim() || 'autres_produits';
    if (!ACTIVITES.includes(activite)) erreurs.push(`Activité "${activite}" invalide`);
  } else if (type === 'decaissement') {
    categorie = String(categorieCell ?? '').trim() || 'fonctionnement';
    if (!DEPENSE_CATEGORIES.includes(categorie)) erreurs.push(`Catégorie "${categorie}" invalide`);
  }

  return { rowNumber, date, type, libelle, montant, activite, categorie, erreurs };
}

// Mouvements d'un compte sur une période — même source que la vue globale de
// trésorerie (finance.service.js → getMouvements), filtrée à ce compte.
router.get(
  '/:id/mouvements',
  requirePermission('finance', 'read'),
  asyncHandler(async (req, res) => {
    const { rows: compteRows } = await query('SELECT id FROM finance_comptes WHERE id = $1', [req.params.id]);
    if (!compteRows[0]) throw notFound('Compte introuvable');
    const from = req.query.from || new Date(new Date().setDate(new Date().getDate() - 30)).toISOString().slice(0, 10);
    const to = req.query.to || new Date().toISOString().slice(0, 10);
    const rows = await getMouvements({ from, to, compteId: req.params.id });
    res.json(rows);
  })
);

router.get(
  '/:id/mouvements/export',
  requirePermission('finance', 'read'),
  asyncHandler(async (req, res) => {
    const { rows: compteRows } = await query('SELECT * FROM finance_comptes WHERE id = $1', [req.params.id]);
    if (!compteRows[0]) throw notFound('Compte introuvable');
    const compte = compteRows[0];
    const from = req.query.from || new Date(new Date().setDate(new Date().getDate() - 30)).toISOString().slice(0, 10);
    const to = req.query.to || new Date().toISOString().slice(0, 10);
    const rows = await getMouvements({ from, to, compteId: req.params.id });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Mouvements');
    sheet.columns = [
      { header: 'Date', key: 'date_mouvement', width: 14 },
      { header: 'Type', key: 'type', width: 16 },
      { header: 'Libellé', key: 'libelle', width: 40 },
      { header: 'Montant', key: 'montant', width: 16 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const r of rows) {
      sheet.addRow({
        date_mouvement: new Date(r.date_mouvement).toLocaleDateString('fr-FR'),
        type: r.type === 'encaissement' ? 'Encaissement' : 'Décaissement',
        libelle: r.libelle,
        montant: Number(r.montant),
      });
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="mouvements-${compte.code}-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  })
);

router.post(
  '/:id/mouvements/import',
  requirePermission('finance', 'create'),
  uploadMemory.single('fichier'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Fichier Excel requis');
    const { rows: compteRows } = await query('SELECT id FROM finance_comptes WHERE id = $1', [req.params.id]);
    if (!compteRows[0]) throw notFound('Compte introuvable');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(req.file.buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) throw badRequest('Feuille Excel introuvable dans le fichier');

    const lignes = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const values = Array.isArray(row.values) ? row.values : [];
      const vide = values.every((v) => v === undefined || v === null || v === '');
      if (vide) return;
      lignes.push(parseLigneImport(row, rowNumber));
    });

    if (lignes.length === 0) throw badRequest('Aucune ligne de données trouvée dans le fichier');

    const erreurs = lignes
      .filter((l) => l.erreurs.length > 0)
      .map((l) => ({ ligne: l.rowNumber, message: l.erreurs.join('; ') }));

    if (erreurs.length > 0) {
      res.status(400).json({ importes: 0, erreurs });
      return;
    }

    await withTransaction(async (client) => {
      for (const l of lignes) {
        if (l.type === 'encaissement') {
          await client.query(
            `INSERT INTO finance_recettes (compte_id, date_recette, source, montant, activite, created_by)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [req.params.id, l.date, l.libelle, l.montant, l.activite, req.user.id]
          );
          await adjustCompteSolde(client, { compteId: req.params.id, delta: l.montant });
        } else {
          await client.query(
            `INSERT INTO finance_depenses (compte_id, date_depense, categorie, libelle, montant, created_by)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [req.params.id, l.date, l.categorie, l.libelle, l.montant, req.user.id]
          );
          await adjustCompteSolde(client, { compteId: req.params.id, delta: -l.montant });
        }
      }
    });

    await logAudit({
      userId: req.user.id,
      action: 'create',
      moduleCode: 'finance',
      entityType: 'import_mouvements',
      entityId: req.params.id,
      details: { count: lignes.length },
      ip: req.ip,
    });
    res.status(201).json({ importes: lignes.length, erreurs: [] });
  })
);

export default router;
