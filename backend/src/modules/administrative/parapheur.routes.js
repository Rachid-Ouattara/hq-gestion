// Parapheur électronique : visas successifs puis signature d'un courrier
// sortant ou d'une note de service.
import { Router } from 'express';
import { asyncHandler, badRequest, forbidden, notFound } from '../../lib/http.js';
import { hasPermission, requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { notifyUser } from '../../lib/notifications.js';
import { courrierLisible } from './confidentialite.js';
import { joindreLettrePdf } from './lettre.js';
import { chargerDocument, circuitActif, codeVerification, empreinte } from './parapheur.js';
import { parapheurAnnulationSchema, parapheurDecisionSchema, parapheurSchema } from './administrative.schemas.js';

const router = Router();

const LIBELLE = { courrier: 'le courrier', note: 'la note de service' };
const titreDoc = (type, d) => `${LIBELLE[type]} « ${d.objet} » (${d.numero})`;

// Personnes pouvant viser ou signer : comptes actifs ayant la gestion ou la
// validation du module Administratif.
const SQL_HABILITES = `
  SELECT u.id, u.full_name, r.code AS role_code, rp.can_validate
    FROM users u
    JOIN roles r ON r.id = u.role_id
    JOIN role_module_permissions rp ON rp.role_id = u.role_id AND rp.module_code = 'administrative'
   WHERE u.is_active = true AND (rp.can_update OR rp.can_validate)`;

const COLONNES_CIRCUIT = `
  p.*, ini.full_name AS initie_par_nom, ann.full_name AS annule_par_nom,
  COALESCE(c.numero, n.numero) AS numero, COALESCE(c.objet, n.objet) AS objet,
  c.confidentiel,
  (SELECT u.full_name FROM administrative_parapheur_etapes e JOIN users u ON u.id = e.user_id
    WHERE e.parapheur_id = p.id AND e.statut = 'en_attente') AS etape_courante_nom`;
const JOINTURES = `
  LEFT JOIN users ini ON ini.id = p.initie_par
  LEFT JOIN users ann ON ann.id = p.annule_par
  LEFT JOIN administrative_courrier c ON p.entity_type = 'courrier' AND c.id = p.entity_id
  LEFT JOIN administrative_notes n ON p.entity_type = 'note' AND n.id = p.entity_id`;

async function etapesDe(db, parapheurId) {
  const { rows } = await db.query(
    `SELECT e.*, u.full_name AS user_nom
       FROM administrative_parapheur_etapes e JOIN users u ON u.id = e.user_id
      WHERE e.parapheur_id = $1 ORDER BY e.ordre`,
    [parapheurId]
  );
  return rows;
}

const estHabilite = async (req) =>
  (await hasPermission(req, 'administrative', 'update')) || (await hasPermission(req, 'administrative', 'validate'));

async function peutVoirDocument(req, type, id) {
  if (type === 'courrier') return courrierLisible(req.user, id);
  return true;
}

// Mes documents à viser ou signer.
router.get(
  '/a-traiter',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT e.id AS etape_id, e.type AS etape_type, e.recu_le, ${COLONNES_CIRCUIT}
         FROM administrative_parapheur_etapes e
         JOIN administrative_parapheurs p ON p.id = e.parapheur_id
         ${JOINTURES}
        WHERE e.user_id = $1 AND e.statut = 'en_attente' AND p.statut = 'en_cours'
        ORDER BY e.recu_le ASC`,
      [req.user.id]
    );
    res.json(rows);
  })
);

// Suivi des circuits (secrétariat, Direction).
router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    if (!(await estHabilite(req))) throw forbidden('Suivi du parapheur réservé au secrétariat et à la Direction');
    const params = [];
    const where = [];
    if (req.query.statut) {
      params.push(req.query.statut);
      where.push(`p.statut = $${params.length}`);
    }
    const { rows } = await query(
      `SELECT ${COLONNES_CIRCUIT} FROM administrative_parapheurs p ${JOINTURES}
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY p.created_at DESC LIMIT 300`,
      params
    );
    // Objet masqué pour un courrier confidentiel que l'on ne peut pas lire.
    const lisibles = await Promise.all(rows.map((r) => (r.confidentiel ? courrierLisible(req.user, r.entity_id) : true)));
    res.json(rows.map((r, i) => (lisibles[i] ? r : { ...r, objet: 'Courrier confidentiel' })));
  })
);

router.get(
  '/habilites',
  requirePermission('administrative', 'read'),
  asyncHandler(async (_req, res) => {
    const { rows } = await query(`${SQL_HABILITES} ORDER BY rp.can_validate DESC, u.full_name`);
    res.json(rows);
  })
);

// Vérification d'un code imprimé sur un document signé, avec contrôle
// d'intégrité (le contenu actuel correspond-il à ce qui a été signé ?).
router.get(
  '/verifier/:code',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const code = String(req.params.code).trim().toUpperCase();
    const { rows } = await query(`SELECT ${COLONNES_CIRCUIT} FROM administrative_parapheurs p ${JOINTURES} WHERE p.code_verification = $1`, [code]);
    const p = rows[0];
    if (!p) return res.json({ trouve: false });
    const etapes = await etapesDe({ query }, p.id);
    const signataire = etapes.find((e) => e.type === 'signature');
    const doc = await chargerDocument({ query }, p.entity_type, p.entity_id);
    const integre = !!doc && empreinte(p.entity_type, doc, signataire?.user_id) === p.empreinte;
    const lisible = await peutVoirDocument(req, p.entity_type, p.entity_id);
    res.json({
      trouve: true,
      valide: p.statut === 'signe',
      statut: p.statut,
      integre,
      entity_type: p.entity_type,
      entity_id: p.entity_id,
      numero: p.numero,
      objet: lisible ? p.objet : 'Courrier confidentiel',
      signataire: signataire?.user_nom,
      signe_le: p.termine_le,
      visas: etapes.filter((e) => e.type === 'visa').map((e) => ({ nom: e.user_nom, le: e.decide_le })),
      annule_par_nom: p.annule_par_nom,
      motif_annulation: p.motif_annulation,
    });
  })
);

// Circuit actuel (et historique) d'un document.
router.get(
  '/entite/:type/:id',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const { type, id } = req.params;
    if (!LIBELLE[type] || !/^[0-9a-f-]{36}$/i.test(id)) throw badRequest('Document invalide');
    if (!(await peutVoirDocument(req, type, id))) throw forbidden('Courrier confidentiel');
    const { rows } = await query(
      `SELECT ${COLONNES_CIRCUIT} FROM administrative_parapheurs p ${JOINTURES}
        WHERE p.entity_type = $1 AND p.entity_id = $2 ORDER BY p.created_at DESC`,
      [type, id]
    );
    const [courant, ...anciens] = rows;
    res.json({ circuit: courant ? { ...courant, etapes: await etapesDe({ query }, courant.id) } : null, anciens });
  })
);

// Lancer un circuit.
router.post(
  '/',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = parapheurSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Circuit invalide : un signataire est requis');
    const { entity_type: type, entity_id: id, viseurs, signataire_id: signataireId, message } = parsed.data;
    if (new Set(viseurs).size !== viseurs.length || viseurs.includes(signataireId)) {
      throw badRequest('Une même personne ne peut figurer qu’une fois dans le circuit');
    }

    const circuit = await withTransaction(async (client) => {
      const doc = await chargerDocument(client, type, id);
      if (!doc) throw notFound('Document introuvable');
      if (type === 'courrier') {
        if (doc.sens !== 'sortant') throw badRequest('Seul un courrier sortant passe au parapheur');
        if (!doc.lettre_corps?.trim()) throw badRequest('Rédigez d’abord la lettre : c’est elle qui sera signée');
        if (doc.validation_statut === 'en_attente') throw badRequest('Ce courrier attend déjà une validation de la Direction');
        if (doc.validation_statut === 'validee') throw badRequest('Ce courrier est déjà validé');
        await client.query('SELECT id FROM administrative_courrier WHERE id = $1 FOR UPDATE', [id]);
      } else {
        if (doc.statut !== 'brouillon') throw badRequest('Seule une note en brouillon peut être soumise à signature');
        await client.query('SELECT id FROM administrative_notes WHERE id = $1 FOR UPDATE', [id]);
      }
      if (await circuitActif(client, type, id)) throw badRequest('Ce document a déjà un circuit en cours ou signé');

      const ids = [...viseurs, signataireId];
      const { rows: habilites } = await client.query(`${SQL_HABILITES} AND u.id = ANY($1::uuid[])`, [ids]);
      const parId = new Map(habilites.map((h) => [h.id, h]));
      const manquant = ids.find((u) => !parId.has(u));
      if (manquant) throw badRequest('Chaque personne du circuit doit être un compte actif du secrétariat ou de la Direction');
      if (!parId.get(signataireId).can_validate) throw badRequest('Le signataire doit avoir le droit de validation (Direction)');

      const { rows: [p] } = await client.query(
        `INSERT INTO administrative_parapheurs (entity_type, entity_id, initie_par, message)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [type, id, req.user.id, message || null]
      );
      for (const [i, userId] of ids.entries()) {
        await client.query(
          `INSERT INTO administrative_parapheur_etapes (parapheur_id, ordre, type, user_id, statut, recu_le)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [p.id, i + 1, i === ids.length - 1 ? 'signature' : 'visa', userId, i === 0 ? 'en_attente' : 'a_venir', i === 0 ? new Date() : null]
        );
      }
      if (type === 'courrier') {
        await client.query(
          `UPDATE administrative_courrier SET validation_statut = 'en_attente', validation_commentaire = NULL, valide_par = NULL, updated_at = now()
            WHERE id = $1`,
          [id]
        );
      }
      await notifyUser(client, {
        userId: ids[0],
        titre: ids.length === 1 ? 'Document à signer' : 'Document à viser',
        message: `${req.user.full_name || 'Le secrétariat'} vous soumet ${titreDoc(type, doc)}${message ? ` — ${message}` : ''}`,
        moduleCode: 'administrative', entityType: type, entityId: id,
      });
      return p;
    });

    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'parapheur', entityId: circuit.id, details: { entity_type: type, entity_id: id, etapes: viseurs.length + 1 }, ip: req.ip });
    res.status(201).json({ ...circuit, etapes: await etapesDe({ query }, circuit.id) });
  })
);

// Viser / signer, ou refuser, l'étape en attente qui me revient.
router.post(
  '/:id/decider',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const parsed = parapheurDecisionSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Décision invalide');
    const { decision, commentaire } = parsed.data;
    if (decision === 'rejete' && (commentaire || '').length < 3) throw badRequest('Indiquez le motif du refus');

    const resultat = await withTransaction(async (client) => {
      const { rows: [p] } = await client.query('SELECT * FROM administrative_parapheurs WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!p) throw notFound('Circuit introuvable');
      if (p.statut !== 'en_cours') throw badRequest('Ce circuit est terminé');
      const { rows: [etape] } = await client.query(
        `SELECT * FROM administrative_parapheur_etapes WHERE parapheur_id = $1 AND statut = 'en_attente'`,
        [p.id]
      );
      if (!etape || etape.user_id !== req.user.id) throw forbidden('Ce n’est pas à vous de viser ou signer ce document');
      const doc = await chargerDocument(client, p.entity_type, p.entity_id);

      await client.query(
        `UPDATE administrative_parapheur_etapes SET statut = $2, commentaire = $3, decide_le = now() WHERE id = $1`,
        [etape.id, decision, commentaire || null]
      );
      const notif = (userId, titre, msg) => notifyUser(client, {
        userId, titre, message: msg, moduleCode: 'administrative', entityType: p.entity_type, entityId: p.entity_id,
      });
      const qui = req.user.full_name || 'Un signataire';

      if (decision === 'rejete') {
        await client.query(`UPDATE administrative_parapheur_etapes SET statut = 'annule' WHERE parapheur_id = $1 AND statut = 'a_venir'`, [p.id]);
        await client.query(`UPDATE administrative_parapheurs SET statut = 'rejete', termine_le = now() WHERE id = $1`, [p.id]);
        if (p.entity_type === 'courrier') {
          await client.query(
            `UPDATE administrative_courrier SET validation_statut = 'rejetee', validation_commentaire = $2, valide_par = $3, updated_at = now() WHERE id = $1`,
            [p.entity_id, commentaire, req.user.id]
          );
        }
        if (p.initie_par) await notif(p.initie_par, 'Document refusé au parapheur', `${qui} a refusé ${titreDoc(p.entity_type, doc)} : ${commentaire}`);
        return { statut: 'rejete' };
      }

      if (etape.type === 'visa') {
        const { rows: [suivante] } = await client.query(
          `UPDATE administrative_parapheur_etapes SET statut = 'en_attente', recu_le = now()
            WHERE parapheur_id = $1 AND ordre = $2 RETURNING *`,
          [p.id, etape.ordre + 1]
        );
        await notif(
          suivante.user_id,
          suivante.type === 'signature' ? 'Document à signer' : 'Document à viser',
          `${titreDoc(p.entity_type, doc)} vous est transmis après le visa de ${qui}.`
        );
        return { statut: 'en_cours' };
      }

      // Signature finale : empreinte, code de vérification, document validé.
      const hash = empreinte(p.entity_type, doc, req.user.id);
      const code = codeVerification(hash, p.id);
      await client.query(
        `UPDATE administrative_parapheurs SET statut = 'signe', empreinte = $2, code_verification = $3, termine_le = now() WHERE id = $1`,
        [p.id, hash, code]
      );
      if (p.entity_type === 'courrier') {
        await client.query(
          `UPDATE administrative_courrier SET validation_statut = 'validee', validation_commentaire = NULL, valide_par = $2,
                  lettre_signataire_id = $2, updated_at = now()
            WHERE id = $1`,
          [p.entity_id, req.user.id]
        );
      }
      if (p.initie_par) {
        await notif(p.initie_par, 'Document signé', `${qui} a signé ${titreDoc(p.entity_type, doc)}.${p.entity_type === 'courrier' ? ' La lettre signée est jointe au courrier, prête à être envoyée.' : ' Elle peut être diffusée.'}`);
      }
      return { statut: 'signe', code_verification: code, entity_type: p.entity_type, entity_id: p.entity_id };
    });

    // Lettre signée jointe automatiquement au courrier.
    if (resultat.statut === 'signe' && resultat.entity_type === 'courrier') {
      await joindreLettrePdf(resultat.entity_id, req.user.id);
    }
    await logAudit({
      userId: req.user.id,
      action: decision === 'rejete' ? 'reject' : 'validate',
      moduleCode: 'administrative', entityType: 'parapheur', entityId: req.params.id,
      details: { decision, commentaire: commentaire || undefined, statut: resultat.statut },
      ip: req.ip,
    });
    res.json(resultat);
  })
);

// Annuler un circuit en cours (secrétariat, Direction) ou une signature
// (Direction seulement), pour permettre de corriger le document.
router.post(
  '/:id/annuler',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const parsed = parapheurAnnulationSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Indiquez le motif de l’annulation');
    const { motif } = parsed.data;
    const peutValider = await hasPermission(req, 'administrative', 'validate');
    const peutGerer = await hasPermission(req, 'administrative', 'update');

    const p = await withTransaction(async (client) => {
      const { rows: [c] } = await client.query('SELECT * FROM administrative_parapheurs WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!c) throw notFound('Circuit introuvable');
      if (c.statut === 'en_cours' && !peutValider && !peutGerer) throw forbidden('Annulation réservée au secrétariat et à la Direction');
      if (c.statut === 'signe' && !peutValider) throw forbidden('Seule la Direction peut annuler une signature');
      if (!['en_cours', 'signe'].includes(c.statut)) throw badRequest('Ce circuit est déjà terminé');
      if (c.statut === 'signe' && c.entity_type === 'note') {
        const { rows: [n] } = await client.query('SELECT statut FROM administrative_notes WHERE id = $1', [c.entity_id]);
        if (n?.statut === 'diffusee') throw badRequest('Note déjà diffusée : sa signature ne peut plus être annulée');
      }
      const doc = await chargerDocument(client, c.entity_type, c.entity_id);
      await client.query(`UPDATE administrative_parapheur_etapes SET statut = 'annule' WHERE parapheur_id = $1 AND statut IN ('a_venir', 'en_attente')`, [c.id]);
      const { rows: [maj] } = await client.query(
        `UPDATE administrative_parapheurs SET statut = 'annule', annule_par = $2, motif_annulation = $3, termine_le = now() WHERE id = $1 RETURNING *`,
        [c.id, req.user.id, motif]
      );
      if (c.entity_type === 'courrier') {
        await client.query(
          `UPDATE administrative_courrier SET validation_statut = NULL, validation_commentaire = NULL, valide_par = NULL, updated_at = now() WHERE id = $1`,
          [c.entity_id]
        );
      }
      // Préviens les personnes déjà sollicitées (sauf soi-même).
      const { rows: concernes } = await client.query(
        `SELECT DISTINCT user_id FROM administrative_parapheur_etapes WHERE parapheur_id = $1 AND recu_le IS NOT NULL AND user_id <> $2`,
        [c.id, req.user.id]
      );
      const aPrevenir = new Set(concernes.map((r) => r.user_id));
      if (c.initie_par && c.initie_par !== req.user.id) aPrevenir.add(c.initie_par);
      for (const userId of aPrevenir) {
        await notifyUser(client, {
          userId, titre: 'Circuit de signature annulé',
          message: `${req.user.full_name || 'Quelqu’un'} a annulé le circuit de ${titreDoc(c.entity_type, doc)} : ${motif}`,
          moduleCode: 'administrative', entityType: c.entity_type, entityId: c.entity_id,
        });
      }
      return maj;
    });

    await logAudit({ userId: req.user.id, action: 'update', moduleCode: 'administrative', entityType: 'parapheur', entityId: p.id, details: { annule: true, motif }, ip: req.ip });
    res.json(p);
  })
);

export default router;
