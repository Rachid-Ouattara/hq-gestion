import { Router } from 'express';
import ExcelJS from 'exceljs';
import { asyncHandler, badRequest, notFound, forbidden } from '../../lib/http.js';
import { requirePermission, requireAdmin, hasPermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction, pool } from '../../db/pool.js';
import { submitForValidation, decideValidation, getEntityStatus } from '../../lib/validationWorkflow.js';
import { notifyRole, notifyUser } from '../../lib/notifications.js';
import { congeSchema, decisionSchema, ajustementSoldeSchema, rappelCongeSchema, typeAbsenceSchema, jourFerieSchema, parametresCongesSchema } from './rh.schemas.js';
import { resolveActingEmploye, resolveSelfEmploye, resolveResponsableValideur } from './scope.js';

const router = Router();
const ENTITY_TYPE = 'conge';

async function chargerParametres(runner = pool) {
  const { rows } = await runner.query('SELECT * FROM rh_parametres_conges WHERE id = 1');
  return rows[0];
}

// US-CNG-03 — jours ouvrés entre deux dates, hors jours de repos hebdomadaire
// et jours fériés (paramétrables). Une demi-journée ne peut porter que sur
// une demande d'un seul jour.
async function calculerJoursOuvres({ date_debut, date_fin, demi_journee }) {
  const debut = new Date(date_debut);
  const fin = new Date(date_fin);
  if (Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime()) || fin < debut) {
    throw badRequest('Période invalide');
  }
  const parametres = await chargerParametres();
  const reposHebdo = new Set(parametres.jours_repos_hebdo);
  const { rows: feries } = await pool.query(
    `SELECT date FROM rh_jours_feries WHERE date BETWEEN $1 AND $2`,
    [date_debut, date_fin]
  );
  const joursFeries = new Set(feries.map((f) => f.date.toISOString().slice(0, 10)));

  let jours = 0;
  const curseur = new Date(debut);
  while (curseur <= fin) {
    const iso = curseur.toISOString().slice(0, 10);
    if (!reposHebdo.has(curseur.getDay()) && !joursFeries.has(iso)) jours += 1;
    curseur.setDate(curseur.getDate() + 1);
  }
  if (demi_journee) {
    if (date_debut !== date_fin) throw badRequest('Une demi-journée ne peut porter que sur une seule date');
    jours = jours > 0 ? 0.5 : 0;
  }
  return jours;
}

async function chargerSolde(employeId, annee) {
  await pool.query(
    `INSERT INTO rh_soldes_conges (employe_id, annee) VALUES ($1,$2) ON CONFLICT (employe_id, annee) DO NOTHING`,
    [employeId, annee]
  );
  const { rows } = await pool.query('SELECT * FROM rh_soldes_conges WHERE employe_id = $1 AND annee = $2', [employeId, annee]);
  const solde = rows[0];
  const { rows: attenteRows } = await pool.query(
    `SELECT COALESCE(SUM(nombre_jours), 0) AS total
       FROM rh_conges c JOIN rh_types_absence t ON t.code = c.type_absence_code
      WHERE c.employe_id = $1 AND c.statut = 'soumise' AND t.decompte_solde = true
        AND EXTRACT(YEAR FROM c.date_debut) = $2`,
    [employeId, annee]
  );
  const enAttente = Number(attenteRows[0].total);
  const restant = Number(solde.acquis) + Number(solde.report_annee_precedente) + Number(solde.ajustement) - Number(solde.pris) - enAttente;
  return { ...solde, en_attente: enAttente, restant };
}

async function verifierChevauchement(employeId, dateDebut, dateFin, excludeId) {
  const { rows } = await pool.query(
    `SELECT id FROM rh_conges
      WHERE employe_id = $1 AND statut IN ('soumise','validee') AND id != COALESCE($4::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND date_debut <= $3 AND date_fin >= $2`,
    [employeId, dateDebut, dateFin, excludeId || null]
  );
  return rows.length > 0;
}

async function notifierValideurCourant(client, validation, conge) {
  if (!validation || validation.status !== 'submitted') return;
  const titre = 'Congé à valider';
  const message = `${conge.employe_nom} ${conge.employe_prenom} a soumis une demande de congé (${conge.numero}).`;
  if (validation.valideur_employe_id) {
    const { rows } = await client.query('SELECT user_id FROM rh_employes WHERE id = $1', [validation.valideur_employe_id]);
    if (rows[0]?.user_id) {
      await notifyUser(client, { userId: rows[0].user_id, titre, message, moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge.id });
    }
  } else if (validation.valideur_role_code) {
    await notifyRole(client, { roleCode: validation.valideur_role_code, titre, message, moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge.id, critique: true });
  }
}

router.get(
  '/',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    const params = [];
    const where = [];
    if (acting) {
      params.push([acting.employeId, ...acting.subordinateIds]);
      where.push(`c.employe_id = ANY($${params.length})`);
    } else if (req.query.employe_id) {
      params.push(req.query.employe_id);
      where.push(`c.employe_id = $${params.length}`);
    }
    if (req.query.statut) {
      params.push(req.query.statut);
      where.push(`c.statut = $${params.length}`);
    }
    const { rows } = await query(
      `SELECT c.*, e.nom AS employe_nom, e.prenom AS employe_prenom, t.libelle AS type_libelle
         FROM rh_conges c
         JOIN rh_employes e ON e.id = c.employe_id
         LEFT JOIN rh_types_absence t ON t.code = c.type_absence_code
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY c.created_at DESC`,
      params
    );
    res.json(rows);
  })
);

router.get(
  '/types-absence',
  requirePermission('rh', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query('SELECT * FROM rh_types_absence WHERE is_active = true ORDER BY libelle ASC');
    res.json(rows);
  })
);

router.get(
  '/parametres',
  requirePermission('rh', 'read'),
  asyncHandler(async (_req, res) => {
    res.json(await chargerParametres());
  })
);

router.patch(
  '/parametres',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = parametresCongesSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const p = parsed.data;
    const { rows } = await query(
      `UPDATE rh_parametres_conges SET
         jours_acquis_par_mois = $1, report_max_jours = $2, anticipation_autorisee = $3,
         permission_exceptionnelle_jours_max = $4, jours_repos_hebdo = $5
       WHERE id = 1 RETURNING *`,
      [p.jours_acquis_par_mois, p.report_max_jours, p.anticipation_autorisee, p.permission_exceptionnelle_jours_max, p.jours_repos_hebdo]
    );
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'parametres_conges', entityId: '1', ip: req.ip });
    res.json(rows[0]);
  })
);

router.get(
  '/jours-feries',
  requirePermission('rh', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query('SELECT * FROM rh_jours_feries ORDER BY date ASC');
    res.json(rows);
  })
);

router.post(
  '/jours-feries',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = jourFerieSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Date et libellé requis');
    const { rows } = await query(
      `INSERT INTO rh_jours_feries (date, libelle) VALUES ($1,$2)
       ON CONFLICT (date) DO UPDATE SET libelle = EXCLUDED.libelle RETURNING *`,
      [parsed.data.date, parsed.data.libelle]
    );
    res.status(201).json(rows[0]);
  })
);

router.delete(
  '/jours-feries/:date',
  requireAdmin,
  asyncHandler(async (req, res) => {
    await query('DELETE FROM rh_jours_feries WHERE date = $1', [req.params.date]);
    res.status(204).send();
  })
);

router.get(
  '/calcul-jours',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const { date_debut, date_fin, demi_journee } = req.query;
    if (!date_debut || !date_fin) throw badRequest('Dates requises');
    const jours = await calculerJoursOuvres({ date_debut, date_fin, demi_journee: demi_journee || null });
    res.json({ jours });
  })
);

router.get(
  '/soldes',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    const annee = Number(req.query.annee) || new Date().getFullYear();
    if (acting) {
      res.json(await chargerSolde(acting.employeId, annee));
      return;
    }
    if (req.query.employe_id) {
      res.json(await chargerSolde(req.query.employe_id, annee));
      return;
    }
    const { rows: employes } = await query(`SELECT id, nom, prenom, matricule FROM rh_employes WHERE statut = 'actif' ORDER BY nom ASC`);
    const soldes = await Promise.all(employes.map(async (e) => ({ ...e, ...(await chargerSolde(e.id, annee)) })));
    res.json(soldes);
  })
);

router.get(
  '/soldes/export',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const annee = Number(req.query.annee) || new Date().getFullYear();
    const { rows: employes } = await query(`SELECT id, nom, prenom, matricule FROM rh_employes WHERE statut = 'actif' ORDER BY nom ASC`);
    const soldes = await Promise.all(employes.map(async (e) => ({ ...e, ...(await chargerSolde(e.id, annee)) })));

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(`Soldes congés ${annee}`);
    sheet.columns = [
      { header: 'Matricule', key: 'matricule', width: 14 },
      { header: 'Nom', key: 'nom', width: 18 },
      { header: 'Prénom', key: 'prenom', width: 18 },
      { header: 'Acquis', key: 'acquis', width: 10 },
      { header: 'Report N-1', key: 'report', width: 12 },
      { header: 'Ajustement', key: 'ajustement', width: 12 },
      { header: 'Pris', key: 'pris', width: 10 },
      { header: 'En attente', key: 'en_attente', width: 12 },
      { header: 'Restant', key: 'restant', width: 10 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const s of soldes) {
      sheet.addRow({
        matricule: s.matricule, nom: s.nom, prenom: s.prenom,
        acquis: Number(s.acquis), report: Number(s.report_annee_precedente),
        ajustement: Number(s.ajustement), pris: Number(s.pris),
        en_attente: s.en_attente, restant: s.restant,
      });
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="soldes-conges-${annee}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  })
);

router.post(
  '/soldes/:employe_id/ajuster',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = ajustementSoldeSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Ajustement et motif (3 caractères min.) requis');
    const annee = Number(req.body.annee) || new Date().getFullYear();
    const solde = await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO rh_soldes_conges (employe_id, annee) VALUES ($1,$2) ON CONFLICT (employe_id, annee) DO NOTHING`,
        [req.params.employe_id, annee]
      );
      const { rows } = await client.query(
        `UPDATE rh_soldes_conges SET ajustement = ajustement + $3, updated_at = now()
          WHERE employe_id = $1 AND annee = $2 RETURNING *`,
        [req.params.employe_id, annee, parsed.data.ajustement]
      );
      await client.query(
        `INSERT INTO rh_soldes_conges_historique (solde_id, ajustement, motif, created_by) VALUES ($1,$2,$3,$4)`,
        [rows[0].id, parsed.data.ajustement, parsed.data.motif, req.user.id]
      );
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'solde_conge', entityId: solde.id, ip: req.ip });
    res.json(await chargerSolde(req.params.employe_id, annee));
  })
);

router.get(
  '/equipe-calendrier',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    if (!acting || acting.subordinateIds.length === 0) {
      res.json([]);
      return;
    }
    const params = [acting.subordinateIds];
    const where = [`c.employe_id = ANY($1)`, `c.statut = 'validee'`];
    if (req.query.debut) { params.push(req.query.debut); where.push(`c.date_fin >= $${params.length}`); }
    if (req.query.fin) { params.push(req.query.fin); where.push(`c.date_debut <= $${params.length}`); }
    const { rows } = await query(
      `SELECT c.id, c.numero, c.employe_id, c.date_debut, c.date_fin, c.nombre_jours, e.nom, e.prenom, t.libelle AS type_libelle
         FROM rh_conges c
         JOIN rh_employes e ON e.id = c.employe_id
         LEFT JOIN rh_types_absence t ON t.code = c.type_absence_code
        WHERE ${where.join(' AND ')}
        ORDER BY c.date_debut ASC`,
      params
    );
    res.json(rows);
  })
);

router.get(
  '/:id',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    const { rows } = await query(
      `SELECT c.*, e.nom AS employe_nom, e.prenom AS employe_prenom, t.libelle AS type_libelle, t.justificatif_requis
         FROM rh_conges c JOIN rh_employes e ON e.id = c.employe_id
         LEFT JOIN rh_types_absence t ON t.code = c.type_absence_code
        WHERE c.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Demande de congé introuvable');
    if (acting && ![acting.employeId, ...acting.subordinateIds].includes(rows[0].employe_id)) {
      throw notFound('Demande de congé introuvable');
    }
    const validation = await getEntityStatus({ moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: req.params.id });
    let validateurLabel = null;
    if (validation?.valideur_employe_id) {
      const { rows: v } = await query('SELECT nom, prenom FROM rh_employes WHERE id = $1', [validation.valideur_employe_id]);
      if (v[0]) validateurLabel = `${v[0].prenom} ${v[0].nom} (responsable)`;
    } else if (validation?.valideur_role_code) {
      validateurLabel = `Gestionnaire RH`;
    }
    res.json({ ...rows[0], validation, validateurLabel });
  })
);

router.post(
  '/',
  requirePermission('rh', 'create'),
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    const parsed = congeSchema.safeParse({ ...req.body, employe_id: acting ? acting.employeId : req.body.employe_id });
    if (!parsed.success) throw badRequest('Champs invalides (employé, type, dates requis)');
    const c = parsed.data;
    if (new Date(c.date_fin) < new Date(c.date_debut)) throw badRequest('La date de fin doit être postérieure à la date de début');

    const { rows: typeRows } = await query('SELECT * FROM rh_types_absence WHERE code = $1 AND is_active = true', [c.type_absence_code]);
    if (!typeRows[0]) throw badRequest("Type d'absence inconnu");
    const type = typeRows[0];

    if (await verifierChevauchement(c.employe_id, c.date_debut, c.date_fin, null)) {
      throw badRequest('Cette période chevauche une demande déjà soumise ou validée');
    }

    const nombreJours = await calculerJoursOuvres({ date_debut: c.date_debut, date_fin: c.date_fin, demi_journee: c.demi_journee });
    if (nombreJours <= 0) throw badRequest('Aucun jour ouvré dans cette période');

    if (type.decompte_solde) {
      const parametres = await chargerParametres();
      const annee = new Date(c.date_debut).getFullYear();
      const solde = await chargerSolde(c.employe_id, annee);
      if (!parametres.anticipation_autorisee && nombreJours > solde.restant) {
        throw badRequest(`Solde insuffisant : ${solde.restant} jour(s) disponible(s)`);
      }
    }
    if (type.code === 'permission_exceptionnelle') {
      const parametres = await chargerParametres();
      if (nombreJours > parametres.permission_exceptionnelle_jours_max) {
        throw badRequest(`Permission exceptionnelle limitée à ${parametres.permission_exceptionnelle_jours_max} jour(s)`);
      }
    }

    const { rows } = await query(
      `INSERT INTO rh_conges (employe_id, type_conge, type_absence_code, date_debut, date_fin, demi_journee, nombre_jours, motif, demandeur_id, justificatif_statut)
       VALUES ($1,'autre',$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [c.employe_id, c.type_absence_code, c.date_debut, c.date_fin, c.demi_journee || null, nombreJours, c.motif || null, req.user.id, type.justificatif_requis ? 'en_attente' : 'non_requis']
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    if (acting) {
      const { rows: own } = await query('SELECT employe_id FROM rh_conges WHERE id = $1', [req.params.id]);
      if (!own[0] || own[0].employe_id !== acting.employeId) throw notFound('Demande de congé introuvable');
    }
    const parsed = congeSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const c = parsed.data;
    let nombreJours;
    if (c.date_debut || c.date_fin || c.demi_journee !== undefined) {
      const { rows: existing } = await query('SELECT date_debut, date_fin, demi_journee FROM rh_conges WHERE id = $1', [req.params.id]);
      nombreJours = await calculerJoursOuvres({
        date_debut: c.date_debut || existing[0].date_debut.toISOString().slice(0, 10),
        date_fin: c.date_fin || existing[0].date_fin.toISOString().slice(0, 10),
        demi_journee: c.demi_journee !== undefined ? c.demi_journee : existing[0].demi_journee,
      });
    }
    const { rows } = await query(
      `UPDATE rh_conges SET
         type_absence_code = COALESCE($2, type_absence_code), date_debut = COALESCE($3, date_debut),
         date_fin = COALESCE($4, date_fin), demi_journee = COALESCE($5, demi_journee),
         nombre_jours = COALESCE($6, nombre_jours), motif = COALESCE($7, motif), updated_at = now()
       WHERE id = $1 AND statut = 'brouillon' RETURNING *`,
      [req.params.id, c.type_absence_code, c.date_debut, c.date_fin, c.demi_journee, nombreJours, c.motif]
    );
    if (!rows[0]) throw badRequest('Seule une demande en brouillon peut être modifiée');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.delete(
  '/:id',
  requirePermission('rh', 'delete'),
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    if (acting) {
      const { rows: own } = await query('SELECT employe_id FROM rh_conges WHERE id = $1', [req.params.id]);
      if (!own[0] || own[0].employe_id !== acting.employeId) throw notFound('Demande de congé introuvable');
    }
    const { rows } = await query(
      `DELETE FROM rh_conges WHERE id = $1 AND statut = 'brouillon' RETURNING id`,
      [req.params.id]
    );
    if (!rows[0]) throw badRequest('Seule une demande en brouillon peut être supprimée');
    await logAudit({ userId: req.user.id, action: 'delete', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: req.params.id, ip: req.ip });
    res.status(204).send();
  })
);

router.post(
  '/:id/soumettre',
  requirePermission('rh', 'create'),
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    const conge = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT c.*, e.nom AS employe_nom, e.prenom AS employe_prenom
           FROM rh_conges c JOIN rh_employes e ON e.id = c.employe_id
          WHERE c.id = $1 FOR UPDATE OF c`,
        [req.params.id]
      );
      if (!rows[0]) throw notFound('Demande introuvable');
      if (acting && rows[0].employe_id !== acting.employeId) throw notFound('Demande introuvable');
      if (rows[0].statut !== 'brouillon') throw badRequest('Seule une demande en brouillon peut être soumise');

      const { rows: updated } = await client.query(
        `UPDATE rh_conges SET statut = 'soumise', updated_at = now() WHERE id = $1 RETURNING *`,
        [req.params.id]
      );
      return { ...updated[0], employe_nom: rows[0].employe_nom, employe_prenom: rows[0].employe_prenom };
    });

    const validation = await submitForValidation({
      moduleCode: 'rh',
      entityType: ENTITY_TYPE,
      entityId: conge.id,
      userId: req.user.id,
      typeCle: conge.type_absence_code,
      resolveHierarchique: () => resolveResponsableValideur(conge.employe_id),
    });

    if (validation.status === 'validated') {
      // Aucun niveau résolvable : validation automatique immédiate.
      await appliquerDecisionFinale(conge, 'validated');
    } else {
      await withTransaction(async (client) => {
        await notifierValideurCourant(client, validation, conge);
      });
    }

    await logAudit({ userId: req.user.id, action: 'submit', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge.id, ip: req.ip });
    const { rows: final } = await query('SELECT * FROM rh_conges WHERE id = $1', [conge.id]);
    res.json(final[0]);
  })
);

async function appliquerDecisionFinale(conge, decision) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE rh_conges SET statut = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [conge.id, decision === 'validated' ? 'validee' : 'rejetee']
    );
    const conge_ = rows[0];

    if (decision === 'validated') {
      const { rows: typeRows } = await client.query('SELECT decompte_solde FROM rh_types_absence WHERE code = $1', [conge_.type_absence_code]);
      if (typeRows[0]?.decompte_solde) {
        const annee = new Date(conge_.date_debut).getFullYear();
        await client.query(
          `INSERT INTO rh_soldes_conges (employe_id, annee) VALUES ($1,$2) ON CONFLICT (employe_id, annee) DO NOTHING`,
          [conge_.employe_id, annee]
        );
        await client.query(
          `UPDATE rh_soldes_conges SET pris = pris + $3, updated_at = now() WHERE employe_id = $1 AND annee = $2`,
          [conge_.employe_id, annee, conge_.nombre_jours]
        );
      }

      // Un congé validé peut chevaucher des séances déjà planifiées pour ce
      // formateur — l'école n'a pas de compte applicatif, on prévient donc la
      // Direction avec tout le contexte pour qu'elle réaffecte/reporte et
      // recontacte l'école elle-même.
      const { rows: seances } = await client.query(
        `SELECT s.id, s.numero, s.date_seance, e.nom AS employe_nom, e.prenom AS employe_prenom,
                ec.nom AS ecole_nom
           FROM formation_seances s
           JOIN rh_employes e ON e.id = s.formateur_id
           LEFT JOIN formation_ecoles ec ON ec.id = s.ecole_id
          WHERE s.formateur_id = $1 AND s.statut = 'planifiee'
            AND s.date_seance BETWEEN $2 AND $3`,
        [conge_.employe_id, conge_.date_debut, conge_.date_fin]
      );
      for (const s of seances) {
        await notifyRole(client, {
          roleCode: 'direction',
          titre: 'Séance à réaffecter — formateur en congé',
          message: `${s.employe_prenom} ${s.employe_nom} est en congé le ${new Date(s.date_seance).toLocaleDateString('fr-FR')} — la séance ${s.numero}${s.ecole_nom ? ` (${s.ecole_nom})` : ''} doit être réaffectée ou reportée.`,
          moduleCode: 'formation',
          entityType: 'seance',
          entityId: s.id,
          critique: true,
        });
      }
    }

    return conge_;
  });
}

async function deciderCommun(req) {
  const parsed = decisionSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("La décision doit être 'validated' ou 'rejected'");
  const { decision, comment } = parsed.data;

  const { rows: congeRows } = await query(
    `SELECT c.*, e.user_id AS employe_user_id FROM rh_conges c JOIN rh_employes e ON e.id = c.employe_id WHERE c.id = $1`,
    [req.params.id]
  );
  if (!congeRows[0]) throw notFound('Demande de congé introuvable');
  const conge = congeRows[0];

  // RG-CNG-04 — un employé (quel que soit le niveau en cours) ne peut
  // jamais valider sa propre demande.
  if (conge.employe_user_id && conge.employe_user_id === req.user.id) {
    throw forbidden('Vous ne pouvez pas valider votre propre demande');
  }

  const pending = await getEntityStatus({ moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: req.params.id });
  if (!pending || pending.status !== 'submitted') throw badRequest('Aucune demande de validation en attente pour cette demande');

  return { conge, pending, decision, comment };
}

router.post(
  '/:id/decider',
  requirePermission('rh', 'validate'),
  asyncHandler(async (req, res) => {
    const { conge, pending, decision, comment } = await deciderCommun(req);
    const resultat = await decideValidation({
      validationId: pending.id,
      decision, userId: req.user.id, comment,
      resolveHierarchique: () => resolveResponsableValideur(conge.employe_id),
    });
    const conge_ = await finaliserDecision(conge, resultat);
    await logAudit({ userId: req.user.id, action: decision === 'validated' ? 'validate' : 'reject', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge.id, ip: req.ip });
    res.json(conge_);
  })
);

router.post(
  '/:id/decider-manager',
  asyncHandler(async (req, res) => {
    const selfEmployeId = await resolveSelfEmploye(req);
    if (!selfEmployeId) throw forbidden('Compte non lié à une fiche employé');
    const { conge, pending, decision, comment } = await deciderCommun(req);
    if (pending.valideur_employe_id !== selfEmployeId) {
      throw forbidden("Ce n'est pas à vous de décider de cette demande à ce niveau");
    }
    const resultat = await decideValidation({
      validationId: pending.id, decision, userId: req.user.id, comment,
      resolveHierarchique: () => resolveResponsableValideur(conge.employe_id),
    });
    const conge_ = await finaliserDecision(conge, resultat);
    await logAudit({ userId: req.user.id, action: decision === 'validated' ? 'validate' : 'reject', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge.id, ip: req.ip });
    res.json(conge_);
  })
);

async function finaliserDecision(conge, resultat) {
  if (resultat.status === 'rejected') {
    return appliquerDecisionFinale(conge, 'rejected');
  }
  if (resultat.fully_validated) {
    return appliquerDecisionFinale(conge, 'validated');
  }
  // Avance au niveau suivant : notifie le nouveau valideur, statut inchangé.
  await withTransaction(async (client) => {
    await notifierValideurCourant(client, resultat, conge);
  });
  const { rows } = await query('SELECT * FROM rh_conges WHERE id = $1', [conge.id]);
  return rows[0];
}

router.post(
  '/:id/annuler',
  // US-CNG-04 — l'annulation est initiée par l'employé lui-même (son propre
  // dossier) ; les rôles self-service n'ont pas rh:update de manière
  // générale (ils ne doivent pas pouvoir modifier d'autres ressources RH),
  // donc la vérification se fait ici par propriété plutôt que par permission.
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    const { rows } = await query('SELECT * FROM rh_conges WHERE id = $1', [req.params.id]);
    if (!rows[0]) throw notFound('Demande introuvable');
    if (acting) {
      if (rows[0].employe_id !== acting.employeId) throw notFound('Demande introuvable');
    } else if (!(await hasPermission(req, 'rh', 'update'))) {
      throw forbidden('Droit manquant : update sur rh');
    }
    const conge = rows[0];

    if (['brouillon', 'soumise'].includes(conge.statut)) {
      const { rows: updated } = await query(
        `UPDATE rh_conges SET statut = 'annulee', updated_at = now() WHERE id = $1 RETURNING *`,
        [conge.id]
      );
      await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge.id, ip: req.ip });
      res.json(updated[0]);
      return;
    }
    if (conge.statut === 'validee') {
      const { rows: updated } = await query(
        `UPDATE rh_conges SET statut = 'annulation_demandee', updated_at = now() WHERE id = $1 RETURNING *`,
        [conge.id]
      );
      await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge.id, ip: req.ip });
      res.json(updated[0]);
      return;
    }
    throw badRequest('Cette demande ne peut pas être annulée');
  })
);

router.post(
  '/:id/annulation/confirmer',
  requirePermission('rh', 'validate'),
  asyncHandler(async (req, res) => {
    const conge_ = await withTransaction(async (client) => {
      const { rows } = await client.query(`SELECT * FROM rh_conges WHERE id = $1 AND statut = 'annulation_demandee'`, [req.params.id]);
      if (!rows[0]) throw badRequest("Aucune annulation en attente pour cette demande");
      const conge = rows[0];
      const { rows: typeRows } = await client.query('SELECT decompte_solde FROM rh_types_absence WHERE code = $1', [conge.type_absence_code]);
      if (typeRows[0]?.decompte_solde) {
        const annee = new Date(conge.date_debut).getFullYear();
        await client.query(
          `UPDATE rh_soldes_conges SET pris = pris - $3, updated_at = now() WHERE employe_id = $1 AND annee = $2`,
          [conge.employe_id, annee, conge.nombre_jours]
        );
      }
      const { rows: updated } = await client.query(
        `UPDATE rh_conges SET statut = 'annulee', updated_at = now() WHERE id = $1 RETURNING *`,
        [conge.id]
      );
      return updated[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge_.id, ip: req.ip });
    res.json(conge_);
  })
);

router.post(
  '/:id/annulation/refuser',
  requirePermission('rh', 'validate'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `UPDATE rh_conges SET statut = 'validee', updated_at = now() WHERE id = $1 AND statut = 'annulation_demandee' RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) throw badRequest("Aucune annulation en attente pour cette demande");
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.post(
  '/:id/rappel',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = rappelCongeSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Motif requis (3 caractères min.)');
    const conge_ = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT c.*, e.nom, e.prenom, e.user_id FROM rh_conges c JOIN rh_employes e ON e.id = c.employe_id WHERE c.id = $1 AND c.statut = 'validee'`,
        [req.params.id]
      );
      if (!rows[0]) throw badRequest("Cette demande n'est pas un congé validé en cours");
      const conge = rows[0];
      const { rows: updated } = await client.query(
        `UPDATE rh_conges SET rappel_demande_le = now(), rappel_motif = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [conge.id, parsed.data.motif]
      );
      if (conge.user_id) {
        await notifyUser(client, {
          userId: conge.user_id,
          titre: 'Rappel pendant votre congé',
          message: `La Direction vous demande de reprendre contact : ${parsed.data.motif}`,
          moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge.id, critique: true,
        });
      }
      return updated[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: ENTITY_TYPE, entityId: conge_.id, ip: req.ip });
    res.json(conge_);
  })
);

router.patch(
  '/types-absence/:code',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const parsed = typeAbsenceSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const t = parsed.data;
    const { rows } = await query(
      `UPDATE rh_types_absence SET
         libelle = COALESCE($2, libelle), decompte_solde = COALESCE($3, decompte_solde),
         impact_paie = COALESCE($4, impact_paie), justificatif_requis = COALESCE($5, justificatif_requis),
         is_active = COALESCE($6, is_active)
       WHERE code = $1 RETURNING *`,
      [req.params.code, t.libelle, t.decompte_solde, t.impact_paie, t.justificatif_requis, t.is_active]
    );
    if (!rows[0]) throw notFound("Type d'absence introuvable");
    res.json(rows[0]);
  })
);

export default router;
