import { join } from 'node:path';
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { asyncHandler, badRequest, forbidden, notFound } from '../../lib/http.js';
import { requirePermission, loadPermissions } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { employeSchema, CHAMPS_DATE_EFFET } from './rh.schemas.js';
import { resolveActingEmploye } from './scope.js';
import { uploadPhoto, uploadMemory, unlink, UPLOAD_DIR } from '../attachments/storage.js';
import { ARRIVEE_ITEMS, DEPART_ITEMS } from './checklists.constants.js';

const router = Router();

const COMPLETUDE_CATEGORIES = [
  { value: 'identite', label: "Pièce d'identité" },
  { value: 'diplome', label: 'Diplôme' },
  { value: 'contrat_signe', label: 'Contrat signé' },
  { value: 'rib', label: 'RIB / Mobile Money' },
];

const SELECT_WITH_RESPONSABLE = `
  SELECT e.*, r.nom AS responsable_nom, r.prenom AS responsable_prenom,
         en.nom AS entite_nom, s.nom AS site_nom, p.intitule AS poste_referentiel_intitule
    FROM rh_employes e
    LEFT JOIN rh_employes r ON r.id = e.responsable_id
    LEFT JOIN rh_entites en ON en.id = e.entite_id
    LEFT JOIN rh_sites s ON s.id = e.site_id
    LEFT JOIN rh_postes_referentiel p ON p.id = e.poste_referentiel_id
`;

async function genererMatricule(client) {
  const { rows } = await client.query(`SELECT 'EMP-' || lpad(nextval('rh_employes_matricule_seq')::text, 5, '0') AS matricule`);
  return rows[0].matricule;
}

async function verifierDoublons(client, { numero_piece_identite, numero_cnss }, excludeId = null) {
  if (numero_piece_identite) {
    const { rows } = await client.query(
      `SELECT id FROM rh_employes WHERE numero_piece_identite = $1 AND statut != 'sorti' AND id != COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`,
      [numero_piece_identite, excludeId]
    );
    if (rows[0]) throw badRequest('Ce numéro de pièce d\'identité est déjà utilisé par un employé actif');
  }
  if (numero_cnss) {
    const { rows } = await client.query(
      `SELECT id FROM rh_employes WHERE numero_cnss = $1 AND statut != 'sorti' AND id != COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`,
      [numero_cnss, excludeId]
    );
    if (rows[0]) throw badRequest('Ce numéro CNSS est déjà utilisé par un employé actif');
  }
}

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const acting = await resolveActingEmploye(req);
    if (!acting) throw forbidden('Réservé aux comptes self-service');
    const { rows } = await query(`${SELECT_WITH_RESPONSABLE} WHERE e.id = $1`, [acting.employeId]);
    if (!rows[0]) throw notFound('Employé introuvable');
    res.json({ ...rows[0], subordinate_ids: acting.subordinateIds });
  })
);

// Vue manager (US-EMP-08) — subordonnés directs et indirects de l'appelant,
// projection restreinte (jamais salaire/CNSS/IFU/bancaire/famille).
router.get(
  '/mon-equipe',
  asyncHandler(async (req, res) => {
    const { rows: meRows } = await query('SELECT id FROM rh_employes WHERE user_id = $1', [req.user.id]);
    if (!meRows[0]) return res.json([]);
    const { rows } = await query(
      `WITH RECURSIVE equipe AS (
         SELECT id FROM rh_employes WHERE responsable_id = $1
         UNION ALL
         SELECT e.id FROM rh_employes e JOIN equipe eq ON e.responsable_id = eq.id
       )
       SELECT e.id, e.matricule, e.nom, e.prenom, e.poste, e.statut, e.email, e.telephone,
              en.nom AS entite_nom, e.photo_chemin
         FROM rh_employes e
         JOIN equipe eq ON eq.id = e.id
         LEFT JOIN rh_entites en ON en.id = e.entite_id
        ORDER BY e.nom ASC, e.prenom ASC`,
      [meRows[0].id]
    );
    res.json(rows);
  })
);

router.get(
  '/export',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.statut) { params.push(req.query.statut); where.push(`e.statut = $${params.length}`); }
    if (req.query.entite_id) { params.push(req.query.entite_id); where.push(`e.entite_id = $${params.length}`); }
    if (req.query.site_id) { params.push(req.query.site_id); where.push(`e.site_id = $${params.length}`); }
    const { rows } = await query(
      `${SELECT_WITH_RESPONSABLE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY e.nom ASC, e.prenom ASC`,
      params
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Dossier du personnel');
    sheet.columns = [
      { header: 'Matricule', key: 'matricule', width: 14 },
      { header: 'Nom', key: 'nom', width: 18 },
      { header: 'Prénom', key: 'prenom', width: 18 },
      { header: 'Poste', key: 'poste', width: 22 },
      { header: 'Entité', key: 'entite_nom', width: 18 },
      { header: 'Statut', key: 'statut', width: 16 },
      { header: 'Date embauche', key: 'date_embauche', width: 14 },
      { header: 'Email', key: 'email', width: 24 },
      { header: 'Téléphone', key: 'telephone', width: 16 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const r of rows) {
      sheet.addRow({
        matricule: r.matricule,
        nom: r.nom,
        prenom: r.prenom,
        poste: r.poste || r.poste_referentiel_intitule || '—',
        entite_nom: r.entite_nom || '—',
        statut: r.statut,
        date_embauche: r.date_embauche ? new Date(r.date_embauche).toLocaleDateString('fr-FR') : '—',
        email: r.email || '—',
        telephone: r.telephone || '—',
      });
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="dossier-personnel-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  })
);

router.get(
  '/',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.statut) { params.push(req.query.statut); where.push(`e.statut = $${params.length}`); }
    if (req.query.departement) { params.push(req.query.departement); where.push(`e.departement = $${params.length}`); }
    if (req.query.entite_id) { params.push(req.query.entite_id); where.push(`e.entite_id = $${params.length}`); }
    if (req.query.site_id) { params.push(req.query.site_id); where.push(`e.site_id = $${params.length}`); }
    if (req.query.poste_referentiel_id) { params.push(req.query.poste_referentiel_id); where.push(`e.poste_referentiel_id = $${params.length}`); }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`(e.nom ILIKE $${params.length} OR e.prenom ILIKE $${params.length} OR e.matricule ILIKE $${params.length})`);
    }
    const { rows } = await query(
      `${SELECT_WITH_RESPONSABLE}
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY e.nom ASC, e.prenom ASC`,
      params
    );
    res.json(rows);
  })
);

router.get(
  '/:id',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT e.*, r.nom AS responsable_nom, r.prenom AS responsable_prenom,
              en.nom AS entite_nom, s.nom AS site_nom, p.intitule AS poste_referentiel_intitule,
              (SELECT row_to_json(ct) FROM (
                 SELECT id, numero, type_contrat, date_debut, date_fin, salaire_base, statut
                   FROM rh_contrats WHERE employe_id = e.id AND statut = 'actif'
                  ORDER BY date_debut DESC LIMIT 1
               ) ct) AS contrat_actif
         FROM rh_employes e
         LEFT JOIN rh_employes r ON r.id = e.responsable_id
         LEFT JOIN rh_entites en ON en.id = e.entite_id
         LEFT JOIN rh_sites s ON s.id = e.site_id
         LEFT JOIN rh_postes_referentiel p ON p.id = e.poste_referentiel_id
        WHERE e.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Employé introuvable');
    const employe = rows[0];

    const { rows: enfants } = await query(
      'SELECT * FROM rh_employes_enfants WHERE employe_id = $1 ORDER BY date_naissance ASC NULLS LAST',
      [req.params.id]
    );

    const { rows: pieces } = await query(
      `SELECT categorie, count(*)::int AS n FROM pieces_jointes
        WHERE module_code = 'rh' AND entity_type = 'employe' AND entity_id = $1 AND categorie IS NOT NULL
        GROUP BY categorie`,
      [req.params.id]
    );
    const presentes = new Set(pieces.map((p) => p.categorie));
    const manquantes = COMPLETUDE_CATEGORIES.filter((c) => !presentes.has(c.value));
    const completude = {
      pourcentage: Math.round(((COMPLETUDE_CATEGORIES.length - manquantes.length) / COMPLETUDE_CATEGORIES.length) * 100),
      manquantes,
    };

    const { rows: historique } = await query(
      `SELECT h.*, u.full_name AS created_by_nom
         FROM rh_employes_historique h LEFT JOIN users u ON u.id = h.created_by
        WHERE h.employe_id = $1 AND h.applique = true
        ORDER BY h.date_effet DESC, h.created_at DESC`,
      [req.params.id]
    );
    const chronologie = [
      { type: 'embauche', date: employe.date_embauche, libelle: 'Embauche' },
      ...historique.map((h) => ({ type: 'modification', date: h.date_effet, libelle: `${h.champ} modifié`, detail: h, createdByNom: h.created_by_nom })),
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    res.json({ ...employe, enfants, completude, chronologie });
  })
);

router.post(
  '/',
  requirePermission('rh', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = employeSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (nom, prénom, sexe, date de naissance, entité et type de contrat requis)');
    const e = parsed.data;

    const employe = await withTransaction(async (client) => {
      await verifierDoublons(client, e);

      let posteTexte = e.poste || null;
      if (e.poste_referentiel_id) {
        const { rows: posteRows } = await client.query('SELECT intitule FROM rh_postes_referentiel WHERE id = $1', [e.poste_referentiel_id]);
        if (!posteRows[0]) throw badRequest('Poste référentiel introuvable');
        posteTexte = posteRows[0].intitule;
      }
      if (!posteTexte) throw badRequest('Poste requis (texte libre ou référentiel)');

      const matricule = await genererMatricule(client);

      const { rows } = await client.query(
        `INSERT INTO rh_employes (
           matricule, nom, prenom, sexe, date_naissance, lieu_naissance, nationalite,
           type_piece_identite, numero_piece_identite, date_expiration_piece,
           telephone, telephone2, email, adresse, ville, personne_urgence_nom, personne_urgence_telephone,
           situation_matrimoniale, conjoint_nom, numero_cnss, numero_ifu,
           poste, departement, entite_id, site_id, poste_referentiel_id, categorie, echelon,
           date_embauche, type_contrat, salaire_base, mode_paiement, banque, rib_ou_mobile,
           diplomes, langues, competences, responsable_id, created_by
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
           $22,$23,$24,$25,$26,$27,$28,COALESCE($29, CURRENT_DATE),$30,$31,$32,$33,$34,$35,$36,$37,$38,$39
         ) RETURNING *`,
        [
          matricule, e.nom, e.prenom, e.sexe, e.date_naissance, e.lieu_naissance || null, e.nationalite || null,
          e.type_piece_identite || null, e.numero_piece_identite || null, e.date_expiration_piece || null,
          e.telephone || null, e.telephone2 || null, e.email || null, e.adresse || null, e.ville || null,
          e.personne_urgence_nom || null, e.personne_urgence_telephone || null,
          e.situation_matrimoniale || null, e.conjoint_nom || null, e.numero_cnss || null, e.numero_ifu || null,
          posteTexte, e.departement || null, e.entite_id, e.site_id || null, e.poste_referentiel_id || null, e.categorie || null, e.echelon || null,
          e.date_embauche || null, e.type_contrat, e.salaire_base ?? 0, e.mode_paiement || null, e.banque || null, e.rib_ou_mobile || null,
          e.diplomes || null, e.langues || null, e.competences || null, e.responsable_id || null, req.user.id,
        ]
      );
      const employeId = rows[0].id;

      for (const enfant of e.enfants || []) {
        await client.query(
          'INSERT INTO rh_employes_enfants (employe_id, nom, date_naissance) VALUES ($1,$2,$3)',
          [employeId, enfant.nom, enfant.date_naissance || null]
        );
      }

      await client.query(
        `INSERT INTO rh_contrats (employe_id, type_contrat, poste, date_debut, salaire_base, created_by)
         VALUES ($1,$2,$3,COALESCE($4, CURRENT_DATE),$5,$6)`,
        [employeId, e.type_contrat, posteTexte, e.date_embauche || null, e.salaire_base ?? 0, req.user.id]
      );
      for (let i = 0; i < ARRIVEE_ITEMS.length; i++) {
        await client.query(
          `INSERT INTO rh_checklist_items (employe_id, type, item_key, label, ordre) VALUES ($1,'arrivee',$2,$3,$4)`,
          [employeId, ARRIVEE_ITEMS[i].item_key, ARRIVEE_ITEMS[i].label, i]
        );
      }
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'employe', entityId: employe.id, ip: req.ip });
    res.status(201).json(employe);
  })
);

router.patch(
  '/:id',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = employeSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const e = parsed.data;
    const dateEffet = e.date_effet || new Date().toISOString().slice(0, 10);
    const estFuture = dateEffet > new Date().toISOString().slice(0, 10);

    const employe = await withTransaction(async (client) => {
      const { rows: currentRows } = await client.query('SELECT * FROM rh_employes WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!currentRows[0]) throw notFound('Employé introuvable');
      const current = currentRows[0];

      if (e.numero_piece_identite || e.numero_cnss) {
        await verifierDoublons(client, e, req.params.id);
      }

      if (e.poste_referentiel_id) {
        const { rows: posteRows } = await client.query('SELECT intitule FROM rh_postes_referentiel WHERE id = $1', [e.poste_referentiel_id]);
        if (!posteRows[0]) throw badRequest('Poste référentiel introuvable');
        if (!estFuture) e.poste = posteRows[0].intitule;
      }

      if (Object.prototype.hasOwnProperty.call(e, 'enfants')) {
        await client.query('DELETE FROM rh_employes_enfants WHERE employe_id = $1', [req.params.id]);
        for (const enfant of e.enfants || []) {
          await client.query(
            'INSERT INTO rh_employes_enfants (employe_id, nom, date_naissance) VALUES ($1,$2,$3)',
            [req.params.id, enfant.nom, enfant.date_naissance || null]
          );
        }
      }

      const champsImmediats = {};
      for (const [champ, valeur] of Object.entries(e)) {
        if (['enfants', 'date_effet', 'poste_referentiel_id'].includes(champ)) continue;
        if (!(champ in current)) continue;

        if (CHAMPS_DATE_EFFET.includes(champ)) {
          if (String(current[champ] ?? '') === String(valeur ?? '')) continue;
          await client.query(
            `INSERT INTO rh_employes_historique (employe_id, champ, ancienne_valeur, nouvelle_valeur, date_effet, applique, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [req.params.id, champ, current[champ] ?? null, valeur ?? null, dateEffet, !estFuture, req.user.id]
          );
          if (!estFuture) champsImmediats[champ] = valeur;
        } else {
          champsImmediats[champ] = valeur;
        }
      }
      // poste_referentiel_id lui-même suit la même règle de date d'effet que les autres champs d'affectation.
      if (Object.prototype.hasOwnProperty.call(e, 'poste_referentiel_id') && String(current.poste_referentiel_id ?? '') !== String(e.poste_referentiel_id ?? '')) {
        await client.query(
          `INSERT INTO rh_employes_historique (employe_id, champ, ancienne_valeur, nouvelle_valeur, date_effet, applique, created_by)
           VALUES ($1,'poste_referentiel_id',$2,$3,$4,$5,$6)`,
          [req.params.id, current.poste_referentiel_id ?? null, e.poste_referentiel_id ?? null, dateEffet, !estFuture, req.user.id]
        );
        if (!estFuture) {
          champsImmediats.poste_referentiel_id = e.poste_referentiel_id;
          if (e.poste) champsImmediats.poste = e.poste;
        }
      }

      const champsKeys = Object.keys(champsImmediats);
      if (champsKeys.length > 0) {
        const setClauses = champsKeys.map((c, i) => `${c} = $${i + 2}`).join(', ');
        await client.query(
          `UPDATE rh_employes SET ${setClauses}, updated_at = now() WHERE id = $1`,
          [req.params.id, ...champsKeys.map((c) => champsImmediats[c])]
        );
      }

      const { rows } = await client.query(`${SELECT_WITH_RESPONSABLE} WHERE e.id = $1`, [req.params.id]);
      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'employe', entityId: employe.id, details: { date_effet: dateEffet }, ip: req.ip });
    res.json(employe);
  })
);

router.patch(
  '/:id/statut',
  requirePermission('rh', 'update'),
  asyncHandler(async (req, res) => {
    const statut = req.body?.statut;
    if (!['pre_embauche', 'actif', 'suspendu', 'conge_longue_duree', 'sorti'].includes(statut)) throw badRequest('Statut invalide');

    const employe = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE rh_employes SET statut = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [req.params.id, statut]
      );
      if (!rows[0]) throw notFound('Employé introuvable');

      if (statut === 'sorti') {
        await client.query(`UPDATE rh_contrats SET statut = 'resilie', updated_at = now() WHERE employe_id = $1 AND statut = 'actif'`, [req.params.id]);

        const { rows: existing } = await client.query(
          `SELECT id FROM rh_checklist_items WHERE employe_id = $1 AND type = 'depart' LIMIT 1`,
          [req.params.id]
        );
        if (existing.length === 0) {
          for (let i = 0; i < DEPART_ITEMS.length; i++) {
            await client.query(
              `INSERT INTO rh_checklist_items (employe_id, type, item_key, label, ordre) VALUES ($1,'depart',$2,$3,$4)`,
              [req.params.id, DEPART_ITEMS[i].item_key, DEPART_ITEMS[i].label, i]
            );
          }
        }
      }

      return rows[0];
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'employe', entityId: employe.id, details: { statut }, ip: req.ip });
    res.json(employe);
  })
);

router.post(
  '/:id/photo',
  asyncHandler(async (req, res, next) => {
    const acting = await resolveActingEmploye(req);
    if (acting) {
      if (acting.employeId !== req.params.id) return next(forbidden('Vous ne pouvez modifier que votre propre photo'));
    } else {
      const perms = await loadPermissions(req.user.role_id);
      if (!perms.rh?.update) return next(forbidden('Droit manquant : update sur rh'));
    }
    next();
  }),
  uploadPhoto.single('fichier'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Photo requise (image uniquement, 5 Mo max)');
    const { rows } = await query(
      `UPDATE rh_employes SET photo_chemin = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id, req.file.filename]
    );
    if (!rows[0]) {
      await unlink(join(UPLOAD_DIR, req.file.filename)).catch(() => {});
      throw notFound('Employé introuvable');
    }
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'rh', entityType: 'employe', entityId: rows[0].id, details: { photo: true }, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.get(
  '/:id/photo',
  requirePermission('rh', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query('SELECT photo_chemin FROM rh_employes WHERE id = $1', [req.params.id]);
    if (!rows[0]?.photo_chemin) throw notFound('Photo introuvable');
    res.sendFile(join(UPLOAD_DIR, rows[0].photo_chemin), (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'not_found', message: 'Fichier introuvable sur le serveur' });
    });
  })
);

// --- Import Excel en deux temps (US-EMP-06) ---

function parseLigneImport(row, rowNumber, entitesParNom) {
  const erreurs = [];
  const nom = String(row.getCell(1).value ?? '').trim();
  const prenom = String(row.getCell(2).value ?? '').trim();
  const sexeRaw = String(row.getCell(3).value ?? '').trim().toLowerCase();
  const dateNaissanceCell = row.getCell(4).value;
  const dateEmbaucheCell = row.getCell(5).value;
  const typeContratRaw = String(row.getCell(6).value ?? '').trim().toLowerCase();
  const entiteNom = String(row.getCell(7).value ?? '').trim();
  const poste = String(row.getCell(8).value ?? '').trim();
  const email = String(row.getCell(9).value ?? '').trim();
  const telephone = String(row.getCell(10).value ?? '').trim();

  if (!nom) erreurs.push('Nom manquant');
  if (!prenom) erreurs.push('Prénom manquant');

  let sexe = null;
  if (sexeRaw === 'm' || sexeRaw === 'masculin') sexe = 'm';
  else if (sexeRaw === 'f' || sexeRaw === 'féminin' || sexeRaw === 'feminin') sexe = 'f';
  else erreurs.push('Sexe doit être "M" ou "F"');

  const toISO = (cell) => {
    if (cell instanceof Date) return cell.toISOString().slice(0, 10);
    if (typeof cell === 'string' && /^\d{4}-\d{2}-\d{2}/.test(cell.trim())) return cell.trim().slice(0, 10);
    return null;
  };
  const dateNaissance = toISO(dateNaissanceCell);
  if (!dateNaissance) erreurs.push('Date de naissance invalide (format AAAA-MM-JJ)');
  const dateEmbauche = toISO(dateEmbaucheCell);
  if (!dateEmbauche) erreurs.push("Date d'embauche invalide (format AAAA-MM-JJ)");

  const typesValides = ['cdi', 'cdd', 'stage', 'consultant'];
  if (!typesValides.includes(typeContratRaw)) erreurs.push(`Type de contrat doit être l'un de : ${typesValides.join(', ')}`);

  const entiteId = entitesParNom.get(entiteNom.toLowerCase());
  if (!entiteNom) erreurs.push('Entité manquante');
  else if (!entiteId) erreurs.push(`Entité "${entiteNom}" introuvable`);

  if (!poste) erreurs.push('Poste manquant');

  return {
    rowNumber, nom, prenom, sexe, dateNaissance, dateEmbauche,
    typeContrat: typeContratRaw, entiteId, poste,
    email: email || null, telephone: telephone || null, erreurs,
  };
}

router.post(
  '/import',
  requirePermission('rh', 'create'),
  uploadMemory.single('fichier'),
  asyncHandler(async (req, res) => {
    const mode = req.query.mode === 'valider' ? 'valider' : 'controle';
    if (!req.file) throw badRequest('Fichier Excel requis');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(req.file.buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) throw badRequest('Feuille Excel introuvable dans le fichier');

    const { rows: entiteRows } = await query('SELECT id, nom FROM rh_entites');
    const entitesParNom = new Map(entiteRows.map((e) => [e.nom.toLowerCase(), e.id]));

    const lignes = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const values = Array.isArray(row.values) ? row.values : [];
      if (values.every((v) => v === undefined || v === null || v === '')) return;
      lignes.push(parseLigneImport(row, rowNumber, entitesParNom));
    });

    if (lignes.length === 0) throw badRequest('Aucune ligne de données trouvée dans le fichier');

    const erreurs = lignes.filter((l) => l.erreurs.length > 0).map((l) => ({ ligne: l.rowNumber, message: l.erreurs.join('; ') }));

    if (erreurs.length > 0) {
      res.status(400).json({ valides: lignes.length - erreurs.length, importes: 0, erreurs });
      return;
    }

    if (mode === 'controle') {
      res.json({ valides: lignes.length, erreurs: [] });
      return;
    }

    await withTransaction(async (client) => {
      for (const l of lignes) {
        const matricule = await genererMatricule(client);
        const { rows } = await client.query(
          `INSERT INTO rh_employes (matricule, nom, prenom, sexe, date_naissance, telephone, email, poste, entite_id, date_embauche, type_contrat, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [matricule, l.nom, l.prenom, l.sexe, l.dateNaissance, l.telephone, l.email, l.poste, l.entiteId, l.dateEmbauche, l.typeContrat, req.user.id]
        );
        for (let i = 0; i < ARRIVEE_ITEMS.length; i++) {
          await client.query(
            `INSERT INTO rh_checklist_items (employe_id, type, item_key, label, ordre) VALUES ($1,'arrivee',$2,$3,$4)`,
            [rows[0].id, ARRIVEE_ITEMS[i].item_key, ARRIVEE_ITEMS[i].label, i]
          );
        }
      }
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'rh', entityType: 'import_employes', details: { count: lignes.length }, ip: req.ip });
    res.status(201).json({ importes: lignes.length, erreurs: [] });
  })
);

export default router;
