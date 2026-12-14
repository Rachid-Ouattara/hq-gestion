import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { asyncHandler, badRequest, notFound } from '../../lib/http.js';
import { requirePermission } from '../../middleware/rbac.js';
import { logAudit } from '../../middleware/audit.js';
import { query, withTransaction } from '../../db/pool.js';
import { notifyRole, notifyUser } from '../../lib/notifications.js';
import { drawLetterhead, formatNumber, newDocument } from '../../lib/pdf/documentPdf.js';
import { UPLOAD_DIR } from '../attachments/storage.js';
import { dateLongue } from './lettre.js';
import { attestationDemandeSchema, attestationDelivranceSchema, attestationRejetSchema } from './administrative.schemas.js';

// Demandes d'attestation : l'employé demande, le secrétariat délivre ou refuse.
const router = Router();
const STAFF_ROLES = ['admin', 'secretaire', 'direction'];
const isStaff = (user) => STAFF_ROLES.includes(user.role_code);

export const TYPES_ATTESTATION = {
  travail: 'Attestation de travail',
  salaire: 'Attestation de salaire',
  presence: 'Attestation de présence',
  autre: 'Attestation',
};
const CONTRAT = { cdi: 'à durée indéterminée (CDI)', cdd: 'à durée déterminée (CDD)', stage: 'de stage', consultant: 'de consultant' };

const SELECT = `
  SELECT t.*, e.nom, e.prenom, e.matricule, e.sexe, e.statut AS employe_statut, e.date_embauche, e.type_contrat, e.salaire_base,
         COALESCE(pr.intitule, e.poste) AS poste, d.full_name AS demandeur_nom, tp.full_name AS traite_par_nom,
         s.full_name AS signataire_nom
    FROM administrative_attestations t
    JOIN rh_employes e ON e.id = t.employe_id
    LEFT JOIN rh_postes_referentiel pr ON pr.id = e.poste_referentiel_id
    LEFT JOIN users d ON d.id = t.demandeur_id
    LEFT JOIN users tp ON tp.id = t.traite_par
    LEFT JOIN users s ON s.id = t.signataire_id`;

async function charger(id, user) {
  const { rows } = await query(`${SELECT} WHERE t.id = $1`, [id]);
  if (!rows[0]) throw notFound('Demande introuvable');
  if (!isStaff(user) && rows[0].demandeur_id !== user.id) throw notFound('Demande introuvable');
  return rows[0];
}

// « Le Directeur Général » → « le Directeur Général » au milieu d'une phrase.
const enPhrase = (titre) => (titre && /^(Le|La|Les|L’|L')\b/.test(titre) ? titre[0].toLowerCase() + titre.slice(1) : titre);

/** Texte de l'attestation, rédigé à partir du dossier RH. */
export function texteAttestation(a, { entreprise, signataire, titre }) {
  const civ = a.sexe === 'f' ? 'Madame' : a.sexe === 'm' ? 'Monsieur' : 'M./Mme';
  const e = a.sexe === 'f' ? 'e' : a.sexe === 'm' ? '' : '(e)';
  const personne = `${civ} ${a.prenom} ${a.nom.toUpperCase()}${a.matricule ? `, matricule ${a.matricule}` : ''}`;
  const soussigne = `Je soussigné(e), ${signataire || '……………'}${titre ? `, ${enPhrase(titre)}` : ''} de ${entreprise}, atteste que ${personne}`;
  const anciennete = a.date_embauche ? ` depuis le ${dateLongue(a.date_embauche)}` : '';
  const poste = a.poste ? ` en qualité de ${a.poste}` : '';
  const contrat = CONTRAT[a.type_contrat] ? `, sous contrat ${CONTRAT[a.type_contrat]}` : '';

  const paragraphes = [];
  if (a.type === 'presence') {
    paragraphes.push(`${soussigne}, est actuellement en activité au sein de notre structure${poste}, et y exerce effectivement ses fonctions à la date de la présente.`);
  } else {
    paragraphes.push(`${soussigne}, est employé${e} au sein de notre structure${anciennete}${poste}${contrat}.`);
  }
  if (a.type === 'salaire') {
    paragraphes.push(`À ce titre, l'intéressé${e} perçoit un salaire de base mensuel de ${formatNumber(a.salaire_base)} FCFA.`);
  }
  if (a.type === 'autre' && a.motif) paragraphes.push(`La présente est établie à sa demande, pour le motif suivant : ${a.motif}.`);
  paragraphes.push(`En foi de quoi, la présente attestation est délivrée à l'intéressé${e} pour servir et valoir ce que de droit.`);
  return paragraphes;
}

async function enteteDefaut() {
  const { rows } = await query('SELECT * FROM parametres_representations WHERE est_defaut = true LIMIT 1');
  return rows[0] || (await query('SELECT * FROM parametres_entreprise WHERE id = 1')).rows[0] || {};
}

function genererPdf(a, entete) {
  return new Promise((resolve, reject) => {
    const doc = newDocument();
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    drawLetterhead(doc, entete, { titre: '', numero: `N° ${a.numero}`, date: '' });
    doc.moveDown(2);
    doc.font('Helvetica-Bold').fontSize(18).fillColor('#000').text(TYPES_ATTESTATION[a.type].toUpperCase(), 50, doc.y, { width: 495, align: 'center' });
    doc.moveDown(2.5);
    doc.font('Helvetica').fontSize(12).fillColor('#111');
    for (const p of texteAttestation(a, { entreprise: entete.nom_legal || 'Headquarters', signataire: a.signataire_nom, titre: a.signataire_titre })) {
      doc.text(p, 50, doc.y, { width: 495, align: 'justify', lineGap: 4 });
      doc.moveDown(1);
    }
    doc.moveDown(1.5);
    doc.font('Helvetica').fontSize(11).text(`Fait à ${a.lieu || '……………'}, le ${dateLongue(new Date())}`, 300, doc.y, { width: 245, align: 'center' });
    doc.moveDown(1);
    if (a.signataire_titre) doc.font('Helvetica-Bold').text(a.signataire_titre, 300, doc.y, { width: 245, align: 'center' });
    if (a.signataire_nom) doc.font('Helvetica').text(a.signataire_nom, 300, doc.y + 60, { width: 245, align: 'center' });
    doc.end();
  });
}

router.get(
  '/',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [];
    if (!isStaff(req.user)) {
      params.push(req.user.id);
      where.push(`t.demandeur_id = $${params.length}`);
    }
    if (['soumise', 'delivree', 'rejetee'].includes(req.query.statut)) {
      params.push(req.query.statut);
      where.push(`t.statut = $${params.length}`);
    }
    const { rows } = await query(`${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.created_at DESC`, params);
    res.json(rows.map(({ salaire_base, ...r }) => r)); // le salaire n'a pas à circuler dans la liste
  })
);

// Demande : un employé pour lui-même ; le personnel peut aussi demander
// pour un employé (employe_id).
router.post(
  '/',
  requirePermission('administrative', 'create'),
  asyncHandler(async (req, res) => {
    const parsed = attestationDemandeSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Type d’attestation invalide (motif requis pour « autre »)');
    const d = parsed.data;
    let employeId;
    if (d.employe_id && isStaff(req.user)) {
      employeId = d.employe_id;
    } else {
      const { rows } = await query("SELECT id FROM rh_employes WHERE user_id = $1 AND statut <> 'sorti'", [req.user.id]);
      if (!rows[0]) throw badRequest("Votre compte n'est rattaché à aucun dossier employé : adressez-vous au service RH");
      employeId = rows[0].id;
    }
    const demande = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO administrative_attestations (employe_id, demandeur_id, type, motif) VALUES ($1,$2,$3,$4) RETURNING *`,
        [employeId, req.user.id, d.type, d.motif || null]
      );
      await notifyRole(client, {
        roleCode: 'secretaire',
        titre: "Demande d'attestation",
        message: `${req.user.full_name || 'Un employé'} demande une ${TYPES_ATTESTATION[d.type].toLowerCase()} (${rows[0].numero}).`,
        moduleCode: 'administrative', entityType: 'attestation', entityId: rows[0].id,
      });
      return rows[0];
    });
    await logAudit({ userId: req.user.id, action: 'create', moduleCode: 'administrative', entityType: 'attestation', entityId: demande.id, ip: req.ip });
    res.status(201).json(demande);
  })
);

router.get(
  '/:id',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const a = await charger(req.params.id, req.user);
    const entete = await enteteDefaut();
    // Aperçu du texte pour le secrétariat avant délivrance.
    const apercu = isStaff(req.user) && a.statut === 'soumise'
      ? texteAttestation(a, { entreprise: entete.nom_legal || 'Headquarters', signataire: null, titre: null })
      : null;
    if (!isStaff(req.user)) delete a.salaire_base;
    res.json({ ...a, apercu });
  })
);

router.post(
  '/:id/delivrer',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = attestationDelivranceSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Signataire et titre requis');
    const d = parsed.data;
    const a = await charger(req.params.id, req.user);
    if (a.statut !== 'soumise') throw badRequest('Cette demande a déjà été traitée');
    const { rows: sig } = await query('SELECT full_name FROM users WHERE id = $1', [d.signataire_id]);
    if (!sig[0]) throw badRequest('Signataire introuvable');

    const aDelivrer = { ...a, signataire_id: d.signataire_id, signataire_nom: sig[0].full_name, signataire_titre: d.signataire_titre, lieu: d.lieu || null };
    const pdf = await genererPdf(aDelivrer, await enteteDefaut());
    const fichier = `${randomUUID()}.pdf`;
    await writeFile(join(UPLOAD_DIR, fichier), pdf);

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE administrative_attestations SET statut = 'delivree', traite_par = $2, traite_le = now(),
                signataire_id = $3, signataire_titre = $4, lieu = $5, updated_at = now() WHERE id = $1`,
        [a.id, req.user.id, d.signataire_id, d.signataire_titre, d.lieu || null]
      );
      await client.query(
        `INSERT INTO pieces_jointes (module_code, entity_type, entity_id, nom_original, chemin_stockage, type_mime, taille_octets, uploaded_by, categorie)
         VALUES ('administrative','attestation',$1,$2,$3,'application/pdf',$4,$5,'attestation')`,
        [String(a.id), `${a.numero} - ${TYPES_ATTESTATION[a.type]} - ${a.prenom} ${a.nom}.pdf`, fichier, pdf.length, req.user.id]
      );
      if (a.demandeur_id) {
        await notifyUser(client, {
          userId: a.demandeur_id, titre: 'Votre attestation est prête',
          message: `${TYPES_ATTESTATION[a.type]} (${a.numero}) : téléchargez-la depuis « Mes attestations ».`,
          moduleCode: 'administrative', entityType: 'mon_attestation', entityId: a.id,
        });
      }
    });
    await logAudit({ userId: req.user.id, action: 'validate', moduleCode: 'administrative', entityType: 'attestation', entityId: a.id, ip: req.ip });
    res.json({ delivree: true });
  })
);

router.post(
  '/:id/rejeter',
  requirePermission('administrative', 'update'),
  asyncHandler(async (req, res) => {
    const parsed = attestationRejetSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Indiquez le motif du refus');
    const a = await charger(req.params.id, req.user);
    if (a.statut !== 'soumise') throw badRequest('Cette demande a déjà été traitée');
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE administrative_attestations SET statut = 'rejetee', commentaire = $2, traite_par = $3, traite_le = now(), updated_at = now() WHERE id = $1`,
        [a.id, parsed.data.commentaire, req.user.id]
      );
      if (a.demandeur_id) {
        await notifyUser(client, {
          userId: a.demandeur_id, titre: "Demande d'attestation refusée",
          message: `${TYPES_ATTESTATION[a.type]} (${a.numero}) : ${parsed.data.commentaire}`,
          moduleCode: 'administrative', entityType: 'mon_attestation', entityId: a.id,
        });
      }
    });
    await logAudit({ userId: req.user.id, action: 'reject', moduleCode: 'administrative', entityType: 'attestation', entityId: a.id, ip: req.ip });
    res.json({ rejetee: true });
  })
);

// PDF délivré (tel que signé), pour le demandeur ou le personnel.
router.get(
  '/:id/pdf',
  requirePermission('administrative', 'read'),
  asyncHandler(async (req, res) => {
    const a = await charger(req.params.id, req.user);
    if (a.statut !== 'delivree') throw badRequest("L'attestation n'a pas encore été délivrée");
    const { rows } = await query(
      `SELECT chemin_stockage, nom_original FROM pieces_jointes
        WHERE module_code = 'administrative' AND entity_type = 'attestation' AND entity_id = $1
        ORDER BY created_at DESC LIMIT 1`,
      [String(a.id)]
    );
    if (!rows[0]) throw notFound('Fichier introuvable');
    const pdf = await readFile(join(UPLOAD_DIR, rows[0].chemin_stockage));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${a.numero}.pdf"`);
    res.send(pdf);
  })
);

export default router;
