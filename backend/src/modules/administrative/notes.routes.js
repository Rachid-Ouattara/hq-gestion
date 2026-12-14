import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { notifyUser } from '../../lib/notifications.js';
import { noteSchema } from './administrative.schemas.js';
import { circuitActif, verifierModifiable } from './parapheur.js';

const router = Router();

// Le personnel administratif gère toutes les notes ; les autres (employés,
// formateurs) ne voient que les notes diffusées qui leur sont adressées.
const STAFF_ROLES = ['admin', 'secretaire', 'direction'];
const isStaff = (user) => STAFF_ROLES.includes(user.role_code);

const ROLES_CIBLABLES = {
  direction: 'Direction',
  secretaire: 'Secrétariat',
  formateur: 'Formateurs',
  employe: 'Employés',
  admin: 'Administrateurs',
};

function normaliserCibles(c) {
  const uniq = (a) => [...new Set(Array.isArray(a) ? a.filter(Boolean) : [])];
  return { users: uniq(c?.users), services: uniq(c?.services), roles: uniq(c?.roles).filter((r) => ROLES_CIBLABLES[r]) };
}

/** Libellé lisible d'un ciblage (affiché dans la liste quand aucun libellé
 * n'a été saisi). */
async function libelleCibles(client, toutLePersonnel, cibles) {
  if (toutLePersonnel) return 'Tout le personnel';
  const parts = [];
  if (cibles.services.length) {
    const { rows } = await client.query('SELECT nom FROM rh_entites WHERE id = ANY($1::uuid[]) ORDER BY nom', [cibles.services]);
    parts.push(...rows.map((r) => r.nom));
  }
  parts.push(...cibles.roles.map((r) => ROLES_CIBLABLES[r]));
  if (cibles.users.length) parts.push(`${cibles.users.length} personne${cibles.users.length > 1 ? 's' : ''}`);
  return parts.join(', ') || null;
}

/** Personnes visées par une note : tout le personnel actif, ou l'union des
 * personnes choisies, des comptes des employés des services choisis (et de
 * leurs sous-services) et des comptes ayant l'un des rôles choisis. */
async function resoudreDestinataires(client, note) {
  if (note.tout_le_personnel) {
    const { rows } = await client.query('SELECT id FROM users WHERE is_active = true');
    return rows.map((r) => r.id);
  }
  const c = normaliserCibles(note.cibles);
  const { rows } = await client.query(
    `WITH RECURSIVE arbre AS (
        SELECT id FROM rh_entites WHERE id = ANY($2::uuid[])
        UNION
        SELECT e.id FROM rh_entites e JOIN arbre a ON e.parent_id = a.id
     )
     SELECT u.id FROM users u WHERE u.is_active = true AND (
          u.id = ANY($1::uuid[])
       OR u.id IN (SELECT emp.user_id FROM rh_employes emp
                    WHERE emp.user_id IS NOT NULL AND emp.statut <> 'sorti' AND emp.entite_id IN (SELECT id FROM arbre))
       OR u.role_id IN (SELECT id FROM roles WHERE code = ANY($3::text[]))
     )`,
    [c.users, c.services, c.roles]
  );
  return rows.map((r) => r.id);
}

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (!isStaff(req.user)) {
      params.push(req.user.id);
      where.push(`EXISTS (SELECT 1 FROM administrative_notes_destinataires d WHERE d.note_id = n.id AND d.user_id = $${params.length})`);
    }
    if (req.query.statut) {
      params.push(req.query.statut);
      where.push(`n.statut = $${params.length}`);
    }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`n.objet ILIKE $${params.length}`);
    }
    params.push(req.user.id);
    const moi = `$${params.length}`;
    const { rows } = await query(
      `SELECT n.*,
              (SELECT count(*)::int FROM administrative_notes_destinataires d WHERE d.note_id = n.id) AS nb_destinataires,
              (SELECT count(*)::int FROM administrative_notes_destinataires d WHERE d.note_id = n.id AND d.lu_le IS NOT NULL) AS nb_lus,
              (SELECT d.lu_le FROM administrative_notes_destinataires d WHERE d.note_id = n.id AND d.user_id = ${moi}) AS lu_par_moi_le,
              EXISTS (SELECT 1 FROM administrative_notes_destinataires d WHERE d.note_id = n.id AND d.user_id = ${moi}) AS je_suis_destinataire
         FROM administrative_notes n
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY n.created_at DESC`,
      params
    );
    res.json(rows);
  })
);

// Personnes, services et rôles pouvant être ciblés (déclaré avant '/:id').
router.get(
  '/destinataires-options',
  requirePermission('administrative', 'create'),
  asyncHandler(async (_req, res) => {
    const [{ rows: utilisateurs }, { rows: services }] = await Promise.all([
      query(`SELECT u.id, u.full_name, r.code AS role_code FROM users u JOIN roles r ON r.id = u.role_id
              WHERE u.is_active = true ORDER BY u.full_name`),
      query(`SELECT id, nom, type FROM rh_entites WHERE is_active = true ORDER BY type, nom`),
    ]);
    res.json({ utilisateurs, services, roles: Object.entries(ROLES_CIBLABLES).map(([code, label]) => ({ code, label })) });
  })
);

router.get(
  '/:id',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query('SELECT * FROM administrative_notes WHERE id = $1', [req.params.id]);
    if (!rows[0]) throw notFound('Note introuvable');
    const note = rows[0];

    // Ouverture par un destinataire = accusé de lecture.
    const { rows: moi } = await query(
      `UPDATE administrative_notes_destinataires SET lu_le = COALESCE(lu_le, now())
        WHERE note_id = $1 AND user_id = $2 RETURNING lu_le`,
      [note.id, req.user.id]
    );
    if (!isStaff(req.user) && !moi[0]) throw notFound('Note introuvable');

    let destinataires = [];
    if (isStaff(req.user)) {
      ({ rows: destinataires } = await query(
        `SELECT d.user_id, d.lu_le, d.relance_le, u.full_name, r.code AS role_code
           FROM administrative_notes_destinataires d
           JOIN users u ON u.id = d.user_id JOIN roles r ON r.id = u.role_id
          WHERE d.note_id = $1
          ORDER BY d.lu_le IS NOT NULL, u.full_name`,
        [note.id]
      ));
    }
    const { rows: para } = await query(
      `SELECT statut FROM administrative_parapheurs WHERE entity_type = 'note' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [note.id]
    );
    res.json({ ...note, lu_par_moi_le: moi[0]?.lu_le || null, destinataires_liste: destinataires, parapheur_statut: para[0]?.statut || null });
  })
);

router.post(
  '/',
  requirePermission('administrative', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = noteSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (objet et contenu requis)');
    const n = parsed.data;
    const cibles = normaliserCibles(n.cibles);
    const note = await withTransaction(async (client) => {
      const libelle = n.destinataires || (await libelleCibles(client, n.tout_le_personnel === true, cibles));
      const { rows } = await client.query(
        `INSERT INTO administrative_notes (objet, contenu, destinataires, date_note, created_by, tout_le_personnel, cibles)
         VALUES ($1,$2,$3,COALESCE($4, CURRENT_DATE),$5,$6,$7)
         RETURNING *`,
        [n.objet, n.contenu, libelle || null, n.date_note || null, req.user.id, n.tout_le_personnel === true, cibles]
      );
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'note', entityId: note.id, ip: req.ip });
    res.status(201).json(note);
  })
);

router.patch(
  '/:id',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = noteSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const n = parsed.data;
    if (n.objet !== undefined || n.contenu !== undefined || n.date_note !== undefined) await verifierModifiable({ query }, 'note', req.params.id);
    const note = await withTransaction(async (client) => {
      const cibles = n.cibles ? normaliserCibles(n.cibles) : null;
      const ciblageModifie = cibles || typeof n.tout_le_personnel === 'boolean';
      const libelle = n.destinataires
        ?? (ciblageModifie ? await libelleCibles(client, n.tout_le_personnel === true, cibles || normaliserCibles({})) : null);
      const { rows } = await client.query(
        `UPDATE administrative_notes SET
           objet = COALESCE($2, objet), contenu = COALESCE($3, contenu),
           destinataires = COALESCE($4, destinataires), date_note = COALESCE($5, date_note),
           tout_le_personnel = COALESCE($6, tout_le_personnel), cibles = COALESCE($7, cibles), updated_at = now()
         WHERE id = $1 AND statut = 'brouillon' RETURNING *`,
        [req.params.id, n.objet, n.contenu, libelle, n.date_note,
          typeof n.tout_le_personnel === 'boolean' ? n.tout_le_personnel : null, cibles]
      );
      if (!rows[0]) throw badRequest('Seule une note en brouillon peut être modifiée');
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'note', entityId: note.id, ip: req.ip });
    res.json(note);
  })
);

router.post(
  '/:id/diffuser',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const resultat = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM administrative_notes WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw notFound('Note introuvable');
      if (rows[0].statut !== 'brouillon') throw badRequest('Seule une note en brouillon peut être diffusée');
      if ((await circuitActif(client, 'note', rows[0].id))?.statut === 'en_cours') {
        throw badRequest('Cette note est en cours de signature dans le parapheur : attendez la signature pour la diffuser');
      }

      const destinataires = await resoudreDestinataires(client, rows[0]);
      if (destinataires.length === 0) {
        throw badRequest('Aucun destinataire : choisissez « Tout le personnel » ou au moins une personne, un service ou un rôle');
      }

      const { rows: updated } = await client.query(
        `UPDATE administrative_notes SET statut = 'diffusee', diffusee_le = now(), updated_at = now() WHERE id = $1 RETURNING *`,
        [req.params.id]
      );
      await client.query(
        `INSERT INTO administrative_notes_destinataires (note_id, user_id)
         SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
        [req.params.id, destinataires]
      );
      for (const userId of destinataires) {
        await notifyUser(client, {
          userId,
          titre: 'Nouvelle note de service',
          message: `${updated[0].numero} — ${updated[0].objet}`,
          moduleCode: 'administrative',
          entityType: 'note',
          entityId: updated[0].id,
        });
      }
      return { ...updated[0], nb_destinataires: destinataires.length };
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'note', entityId: resultat.id, details: { statut: 'diffusee', destinataires: resultat.nb_destinataires }, ip: req.ip });
    res.json(resultat);
  })
);

// Relance des destinataires qui n'ont pas encore ouvert la note.
router.post(
  '/:id/relancer',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const nb = await withTransaction(async (client) => {
      const { rows: notes } = await client.query('SELECT * FROM administrative_notes WHERE id = $1', [req.params.id]);
      if (!notes[0]) throw notFound('Note introuvable');
      if (notes[0].statut !== 'diffusee') throw badRequest('Seule une note diffusée peut faire l’objet d’une relance');
      const { rows } = await client.query(
        `UPDATE administrative_notes_destinataires SET relance_le = now()
          WHERE note_id = $1 AND lu_le IS NULL RETURNING user_id`,
        [req.params.id]
      );
      for (const r of rows) {
        await notifyUser(client, {
          userId: r.user_id,
          titre: 'Rappel : note de service non lue',
          message: `${notes[0].numero} — ${notes[0].objet}`,
          moduleCode: 'administrative',
          entityType: 'note',
          entityId: notes[0].id,
        });
      }
      return rows.length;
    });
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'note', entityId: req.params.id, details: { relance: nb }, ip: req.ip });
    res.json({ relances: nb });
  })
);

export default router;
