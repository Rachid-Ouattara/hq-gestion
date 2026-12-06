import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission, requireStaff } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query } from '../../db/pool.js';
import { emploiDuTempsSchema, genererPlanningSchema } from './formation.schemas.js';

const router = Router();

const SELECT_BASE = `
  SELECT edt.*, cl.nom AS classe_nom, cl.ecole_id, e.nom AS ecole_nom, sa.nom AS salle_nom,
         emp.nom AS formateur_nom, emp.prenom AS formateur_prenom
    FROM formation_emplois_du_temps edt
    JOIN formation_classes cl ON cl.id = edt.classe_id
    JOIN formation_ecoles e ON e.id = cl.ecole_id
    JOIN formation_salles sa ON sa.id = edt.salle_id
    JOIN rh_employes emp ON emp.id = edt.formateur_id
`;

router.get(
  '/',
  requirePermission('formation', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.classe_id) {
      params.push(req.query.classe_id);
      where.push(`edt.classe_id = $${params.length}`);
    }
    if (req.query.ecole_id) {
      params.push(req.query.ecole_id);
      where.push(`cl.ecole_id = $${params.length}`);
    }
    if (req.query.formateur_id) {
      params.push(req.query.formateur_id);
      where.push(`edt.formateur_id = $${params.length}`);
    }
    const { rows } = await query(
      `${SELECT_BASE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY edt.jour_semaine ASC, edt.heure_debut ASC`,
      params
    );
    res.json(rows);
  })
);

async function validateEdtRefs(data) {
  const { rows: classeRows } = await query('SELECT ecole_id FROM formation_classes WHERE id = $1', [data.classe_id]);
  if (!classeRows[0]) throw badRequest('Classe introuvable');

  const { rows: salleRows } = await query('SELECT ecole_id FROM formation_salles WHERE id = $1', [data.salle_id]);
  if (!salleRows[0]) throw badRequest('Salle introuvable');
  if (salleRows[0].ecole_id !== classeRows[0].ecole_id) throw badRequest("Cette salle n'appartient pas à l'école de la classe");

  const { rows: domaineRows } = await query(
    'SELECT 1 FROM formation_formateur_domaines WHERE employe_id = $1 AND domaine = $2',
    [data.formateur_id, data.domaine]
  );
  if (!domaineRows[0]) throw badRequest("Ce formateur n'est pas déclaré qualifié dans ce domaine");
}

router.post(
  '/',
  requirePermission('formation', 'create'),
  requireStaff,
  asyncHandler(async (req, res) => {
    const parsed = emploiDuTempsSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const d = parsed.data;
    if (d.heure_fin <= d.heure_debut) throw badRequest("L'heure de fin doit être postérieure à l'heure de début");
    await validateEdtRefs(d);

    const { rows } = await query(
      `INSERT INTO formation_emplois_du_temps (classe_id, domaine, jour_semaine, heure_debut, heure_fin, salle_id, formateur_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [d.classe_id, d.domaine, d.jour_semaine, d.heure_debut, d.heure_fin, d.salle_id, d.formateur_id, req.user.id]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'formation', entityType: 'emploi_du_temps', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/:id',
  requirePermission('formation', 'update'),
  requireStaff,
  asyncHandler(async (req, res) => {
    const parsed = emploiDuTempsSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const d = parsed.data;

    const { rows: currentRows } = await query('SELECT * FROM formation_emplois_du_temps WHERE id = $1', [req.params.id]);
    if (!currentRows[0]) throw notFound('Créneau introuvable');
    const merged = { ...currentRows[0], ...d };
    if (merged.heure_fin <= merged.heure_debut) throw badRequest("L'heure de fin doit être postérieure à l'heure de début");
    await validateEdtRefs(merged);

    const { rows } = await query(
      `UPDATE formation_emplois_du_temps SET
         domaine = $2, jour_semaine = $3, heure_debut = $4, heure_fin = $5, salle_id = $6, formateur_id = $7, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, merged.domaine, merged.jour_semaine, merged.heure_debut, merged.heure_fin, merged.salle_id, merged.formateur_id]
    );
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'formation', entityType: 'emploi_du_temps', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.patch(
  '/:id/statut',
  requirePermission('formation', 'update'),
  requireStaff,
  asyncHandler(async (req, res) => {
    const actif = Boolean(req.body?.actif);
    const { rows } = await query(
      `UPDATE formation_emplois_du_temps SET actif = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id, actif]
    );
    if (!rows[0]) throw notFound('Créneau introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'formation', entityType: 'emploi_du_temps', entityId: rows[0].id, details: { actif }, ip: req.ip });
    res.json(rows[0]);
  })
);

router.delete(
  '/:id',
  requirePermission('formation', 'delete'),
  requireStaff,
  asyncHandler(async (req, res) => {
    const { rows } = await query('DELETE FROM formation_emplois_du_temps WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows[0]) throw notFound('Créneau introuvable');
    await logAudit({ userId: req.user.id, action: 'delete', moduleCode: 'formation', entityType: 'emploi_du_temps', entityId: req.params.id, ip: req.ip });
    res.status(204).send();
  })
);

// Génération automatique des séances calendaires à partir des créneaux
// actifs, sur une période donnée — idempotente (ignore les dates déjà
// générées pour un créneau) et avec détection de conflit (formateur ou
// salle déjà occupé·e à ce moment, séance non annulée).
router.post(
  '/generer-planning',
  requirePermission('formation', 'create'),
  requireStaff,
  asyncHandler(async (req, res) => {
    const parsed = genererPlanningSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Période invalide (from, to requis)');
    const { from, to, classe_id } = parsed.data;
    if (new Date(to) < new Date(from)) throw badRequest('La date de fin doit être postérieure à la date de début');

    const params = [];
    const where = ['edt.actif = true'];
    if (classe_id) {
      params.push(classe_id);
      where.push(`edt.classe_id = $${params.length}`);
    }
    const { rows: creneaux } = await query(
      `SELECT edt.*, cl.ecole_id
         FROM formation_emplois_du_temps edt
         JOIN formation_classes cl ON cl.id = edt.classe_id
        WHERE ${where.join(' AND ')}`,
      params
    );

    let generees = 0;
    let dejaExistantes = 0;
    const conflits = [];

    for (const c of creneaux) {
      const { rows: occurrences } = await query(
        `SELECT d::date AS date_seance,
                EXISTS (
                  SELECT 1 FROM formation_seances s
                   WHERE s.emploi_du_temps_id = $1 AND s.date_seance = d::date
                ) AS deja_genere,
                (
                  SELECT s.id FROM formation_seances s
                   WHERE s.date_seance = d::date AND s.statut != 'annulee'
                     AND s.emploi_du_temps_id IS DISTINCT FROM $1
                     AND (s.formateur_id = $2 OR s.salle_id = $3)
                     AND s.heure_debut < $5 AND s.heure_fin > $4
                   LIMIT 1
                ) AS conflit_seance_id
           FROM generate_series($6::date, $7::date, interval '1 day') AS d
          WHERE extract(isodow from d) = $8`,
        [c.id, c.formateur_id, c.salle_id, c.heure_debut, c.heure_fin, from, to, c.jour_semaine]
      );

      for (const occ of occurrences) {
        if (occ.deja_genere) {
          dejaExistantes += 1;
          continue;
        }
        if (occ.conflit_seance_id) {
          conflits.push({
            emploi_du_temps_id: c.id,
            date_seance: occ.date_seance,
            classe_id: c.classe_id,
            raison: 'Formateur ou salle déjà occupé(e) sur ce créneau',
          });
          continue;
        }
        await query(
          `INSERT INTO formation_seances
             (date_seance, heure_debut, heure_fin, lieu_type, ecole_id, salle_id, domaine, formateur_id, classe_id, emploi_du_temps_id, created_by)
           VALUES ($1,$2,$3,'ecole',$4,$5,$6,$7,$8,$9,$10)`,
          [occ.date_seance, c.heure_debut, c.heure_fin, c.ecole_id, c.salle_id, c.domaine, c.formateur_id, c.classe_id, c.id, req.user.id]
        );
        generees += 1;
      }
    }

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'formation', entityType: 'planning_genere', details: { from, to, generees, conflits: conflits.length }, ip: req.ip });
    res.status(201).json({ generees, deja_existantes: dejaExistantes, conflits });
  })
);

export default router;
