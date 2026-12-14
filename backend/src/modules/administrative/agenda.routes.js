import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { notifyUser } from '../../lib/notifications.js';
import { createMeetEvent } from '../../lib/googleCalendar.js';
import { agendaSchema, salleSchema } from './administrative.schemas.js';

const router = Router();

const PARTICIPANTS_SUBQUERY = `
  COALESCE(
    (SELECT json_agg(json_build_object('id', u.id, 'full_name', u.full_name, 'email', u.email) ORDER BY u.full_name)
       FROM administrative_agenda_participants ap JOIN users u ON u.id = ap.user_id
      WHERE ap.agenda_id = a.id),
    '[]'
  ) AS participants_internes
`;

router.get(
  '/participants-disponibles',
  requirePermission('administrative', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query('SELECT id, full_name, email FROM users WHERE is_active = true ORDER BY full_name');
    res.json(rows);
  })
);

// ---- Salles de réunion ----

router.get(
  '/salles',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT * FROM administrative_salles ${req.query.actives === '1' ? 'WHERE actif = true' : ''} ORDER BY actif DESC, nom`
    );
    res.json(rows);
  })
);

router.post(
  '/salles',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = salleSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Nom de la salle requis');
    const s = parsed.data;
    const { rows: exists } = await query('SELECT 1 FROM administrative_salles WHERE lower(nom) = lower($1)', [s.nom]);
    if (exists[0]) throw badRequest('Une salle porte déjà ce nom');
    const { rows } = await query(
      'INSERT INTO administrative_salles (nom, capacite, equipements) VALUES ($1,$2,$3) RETURNING *',
      [s.nom, s.capacite ?? null, s.equipements || null]
    );
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'salle', entityId: rows[0].id, ip: req.ip });
    res.status(201).json(rows[0]);
  })
);

router.patch(
  '/salles/:salleId',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = salleSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const s = parsed.data;
    const actif = typeof req.body?.actif === 'boolean' ? req.body.actif : null;
    const { rows } = await query(
      `UPDATE administrative_salles SET nom = COALESCE($2, nom), capacite = COALESCE($3, capacite),
              equipements = COALESCE($4, equipements), actif = COALESCE($5, actif)
        WHERE id = $1 RETURNING *`,
      [req.params.salleId, s.nom ?? null, s.capacite ?? null, s.equipements ?? null, actif]
    );
    if (!rows[0]) throw notFound('Salle introuvable');
    res.json(rows[0]);
  })
);

/** Rendez-vous planifié qui occupe la salle sur le créneau (sauf `exclureId`). */
async function salleOccupee(db, { salleId, debut, fin, exclureId }) {
  if (!salleId) return null;
  const { rows } = await db.query(
    `SELECT id, titre, date_debut, date_fin FROM administrative_agenda
      WHERE salle_id = $1 AND statut = 'planifie' AND date_debut < $3 AND date_fin > $2
        AND ($4::uuid IS NULL OR id <> $4::uuid)
      ORDER BY date_debut LIMIT 1`,
    [salleId, debut, fin, exclureId || null]
  );
  return rows[0] || null;
}

/** Participants déjà pris sur le créneau (avertissement, non bloquant). */
async function conflitsParticipants(db, { participantIds, debut, fin, exclureId }) {
  if (!participantIds?.length) return [];
  const { rows } = await db.query(
    `SELECT u.id AS user_id, u.full_name, a.id AS agenda_id, a.titre, a.date_debut, a.date_fin
       FROM administrative_agenda a
       JOIN administrative_agenda_participants ap ON ap.agenda_id = a.id
       JOIN users u ON u.id = ap.user_id
      WHERE ap.user_id = ANY($1::uuid[]) AND a.statut = 'planifie'
        AND a.date_debut < $3 AND a.date_fin > $2 AND ($4::uuid IS NULL OR a.id <> $4::uuid)
      ORDER BY u.full_name, a.date_debut`,
    [participantIds, debut, fin, exclureId || null]
  );
  return rows;
}

const heure = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const messageSalle = (o) => `Salle déjà réservée par « ${o.titre} » de ${heure(o.date_debut)} à ${heure(o.date_fin)}`;

// Vérification en direct depuis le formulaire.
router.get(
  '/disponibilites',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { date_debut: debut, date_fin: fin, salle_id: salleId, exclure_id: exclureId } = req.query;
    if (!debut || !fin || Number.isNaN(Date.parse(debut)) || Number.isNaN(Date.parse(fin))) throw badRequest('Créneau invalide');
    const participantIds = String(req.query.participant_ids || '').split(',').filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const [occupee, conflits] = await Promise.all([
      salleOccupee({ query }, { salleId, debut, fin, exclureId }),
      conflitsParticipants({ query }, { participantIds, debut, fin, exclureId }),
    ]);
    res.json({ salle_occupee: occupee ? { ...occupee, message: messageSalle(occupee) } : null, conflits });
  })
);

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.statut) {
      params.push(req.query.statut);
      where.push(`a.statut = $${params.length}`);
    }
    if (req.query.from) {
      params.push(req.query.from);
      where.push(`a.date_debut >= $${params.length}`);
    }
    if (req.query.to) {
      params.push(req.query.to);
      where.push(`a.date_debut <= $${params.length}`);
    }
    const { rows } = await query(
      `SELECT a.*, sa.nom AS salle_nom, ${PARTICIPANTS_SUBQUERY}
         FROM administrative_agenda a
         LEFT JOIN administrative_salles sa ON sa.id = a.salle_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY a.date_debut ASC`,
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
      `SELECT a.*, sa.nom AS salle_nom, ${PARTICIPANTS_SUBQUERY} FROM administrative_agenda a LEFT JOIN administrative_salles sa ON sa.id = a.salle_id WHERE a.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Événement introuvable');
    res.json(rows[0]);
  })
);

router.post(
  '/',
  requirePermission('administrative', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = agendaSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides (titre, dates de début et de fin requis)');
    const e = parsed.data;
    if (new Date(e.date_fin) < new Date(e.date_debut)) throw badRequest('La date de fin doit être postérieure à la date de début');

    const participantIds = e.participant_ids || [];
    let internes = [];
    if (participantIds.length > 0) {
      const { rows } = await query('SELECT id, full_name, email FROM users WHERE id = ANY($1::uuid[])', [participantIds]);
      if (rows.length !== participantIds.length) throw badRequest('Certains participants sont introuvables');
      internes = rows;
    }

    let meetLink = null;
    let googleEventId = null;
    if (e.generer_meet) {
      const { rows: connRows } = await query('SELECT refresh_token FROM google_calendar_connexion WHERE id = 1');
      if (!connRows[0]) throw badRequest('Aucun compte Google Calendar connecté — voir Recrutement → Connexion Google Calendar.');
      const meet = await createMeetEvent({
        refreshToken: connRows[0].refresh_token,
        summary: e.titre,
        description: e.description || '',
        startDateTime: e.date_debut,
        endDateTime: e.date_fin,
        attendeeEmails: internes.filter((u) => u.email).map((u) => u.email),
      });
      meetLink = meet.meetLink;
      googleEventId = meet.eventId;
    }

    let salleNom = null;
    const agenda = await withTransaction(async (client) => {
      if (e.salle_id) {
        // Verrou sur la salle : deux réservations simultanées ne passent pas.
        const { rows: salle } = await client.query('SELECT nom, actif FROM administrative_salles WHERE id = $1 FOR UPDATE', [e.salle_id]);
        if (!salle[0] || !salle[0].actif) throw badRequest('Salle introuvable ou désactivée');
        const occupee = await salleOccupee(client, { salleId: e.salle_id, debut: e.date_debut, fin: e.date_fin });
        if (occupee) throw badRequest(messageSalle(occupee));
        salleNom = salle[0].nom;
      }
      const { rows } = await client.query(
        `INSERT INTO administrative_agenda (titre, description, date_debut, date_fin, lieu, participants, created_by, google_event_id, meet_link, salle_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [e.titre, e.description || null, e.date_debut, e.date_fin, e.lieu || salleNom || null, e.participants || null, req.user.id, googleEventId, meetLink, e.salle_id || null]
      );
      const created = rows[0];

      for (const p of internes) {
        await client.query(
          `INSERT INTO administrative_agenda_participants (agenda_id, user_id) VALUES ($1,$2)`,
          [created.id, p.id]
        );
        if (p.id !== req.user.id) {
          await notifyUser(client, {
            userId: p.id,
            titre: 'Nouvel événement à votre agenda',
            message: `« ${created.titre} » — ${new Date(created.date_debut).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`,
            moduleCode: 'administrative',
            entityType: 'agenda',
            entityId: created.id,
          });
        }
      }

      return created;
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'agenda', entityId: agenda.id, ip: req.ip });
    const conflits = await conflitsParticipants({ query }, { participantIds, debut: agenda.date_debut, fin: agenda.date_fin, exclureId: agenda.id });
    res.status(201).json({ ...agenda, salle_nom: salleNom, participants_internes: internes, conflits });
  })
);

router.patch(
  '/:id',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = agendaSchema.partial().safeParse(req.body);
    if (!parsed.success) throw badRequest('Champs invalides');
    const e = parsed.data;
    const { rows: courant } = await query('SELECT * FROM administrative_agenda WHERE id = $1', [req.params.id]);
    if (!courant[0]) throw notFound('Événement introuvable');
    const salleId = 'salle_id' in (req.body || {}) ? e.salle_id || null : courant[0].salle_id;
    const debut = e.date_debut || courant[0].date_debut;
    const fin = e.date_fin || courant[0].date_fin;
    if (new Date(fin) < new Date(debut)) throw badRequest('La date de fin doit être postérieure à la date de début');
    const occupee = await salleOccupee({ query }, { salleId, debut, fin, exclureId: req.params.id });
    if (occupee) throw badRequest(messageSalle(occupee));
    const { rows } = await query(
      `UPDATE administrative_agenda SET salle_id = $8,
         rappel_veille_le = CASE WHEN $4::timestamptz IS NOT NULL AND $4::timestamptz <> date_debut THEN NULL ELSE rappel_veille_le END,
         rappel_heure_le = CASE WHEN $4::timestamptz IS NOT NULL AND $4::timestamptz <> date_debut THEN NULL ELSE rappel_heure_le END,
         titre = COALESCE($2, titre), description = COALESCE($3, description),
         date_debut = COALESCE($4, date_debut), date_fin = COALESCE($5, date_fin),
         lieu = COALESCE($6, lieu), participants = COALESCE($7, participants), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, e.titre, e.description, e.date_debut, e.date_fin, e.lieu, e.participants, salleId]
    );
    if (!rows[0]) throw notFound('Événement introuvable');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'agenda', entityId: rows[0].id, ip: req.ip });
    res.json(rows[0]);
  })
);

router.post(
  '/:id/terminer',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `UPDATE administrative_agenda SET statut = 'termine', updated_at = now()
       WHERE id = $1 AND statut = 'planifie' RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) throw badRequest('Seul un événement planifié peut être marqué terminé');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'agenda', entityId: rows[0].id, details: { statut: 'termine' }, ip: req.ip });
    res.json(rows[0]);
  })
);

router.post(
  '/:id/annuler',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `UPDATE administrative_agenda SET statut = 'annule', updated_at = now()
       WHERE id = $1 AND statut = 'planifie' RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) throw badRequest('Seul un événement planifié peut être annulé');
    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'agenda', entityId: rows[0].id, details: { statut: 'annule' }, ip: req.ip });
    res.json(rows[0]);
  })
);

export default router;
