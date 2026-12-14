import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { query, withTransaction } from '../../db/pool.js';
import { UPLOAD_DIR, unlink } from '../attachments/storage.js';
import { drawLetterhead, newDocument } from '../../lib/pdf/documentPdf.js';

/** Champs utilisables dans un modèle de lettre, avec leur description. */
export const CHAMPS_MODELE = [
  { cle: 'correspondant', description: 'Destinataire du courrier' },
  { cle: 'objet', description: 'Objet du courrier' },
  { cle: 'numero', description: 'Numéro du courrier (N/Réf)' },
  { cle: 'date', description: 'Date du jour, en toutes lettres' },
  { cle: 'entreprise', description: 'Nom légal de la représentation choisie' },
  { cle: 'signataire', description: 'Nom du signataire' },
  { cle: 'signataire_titre', description: 'Titre du signataire' },
  { cle: 'reference_origine', description: 'Numéro du courrier auquel on répond' },
  { cle: 'date_origine', description: 'Date du courrier auquel on répond' },
  { cle: 'objet_origine', description: 'Objet du courrier auquel on répond' },
];

/** Date en toutes lettres, à la française : « 1er mars 2024 », « 14 décembre 2026 ». */
export const dateLongue = (d) =>
  new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/^1 /, '1er ');

/** Charge tout ce qu'il faut pour rédiger ou imprimer la lettre d'un courrier.
 * `representationId` : en-tête choisi dans le formulaire, pas encore enregistré. */
export async function chargerCourrierLettre(id, { representationId } = {}) {
  const { rows } = await query(
    `SELECT c.*, orig.numero AS orig_numero, orig.date_courrier AS orig_date, orig.objet AS orig_objet,
            orig.confidentiel AS orig_confidentiel,
            cl.nom AS client_nom, cl.adresse AS client_adresse, cl.contact_nom AS client_contact,
            s.full_name AS signataire_nom
       FROM administrative_courrier c
       LEFT JOIN administrative_courrier orig ON orig.id = c.reponse_a
       LEFT JOIN commercial_clients cl ON cl.id = c.client_id
       LEFT JOIN users s ON s.id = c.lettre_signataire_id
      WHERE c.id = $1`,
    [id]
  );
  if (!rows[0]) return null;
  const { rows: rep } = await query(
    `SELECT * FROM parametres_representations
      WHERE id = COALESCE($1::uuid, (SELECT id FROM parametres_representations WHERE est_defaut = true))
      LIMIT 1`,
    [representationId || rows[0].lettre_representation_id]
  );
  let entete = rep[0];
  if (!entete) {
    const { rows: ent } = await query('SELECT * FROM parametres_entreprise WHERE id = 1');
    entete = ent[0] || {};
  }
  // Signature électronique (parapheur signé) : signataire, date, code et visas.
  const { rows: sig } = await query(
    `SELECT p.code_verification, p.termine_le,
            (SELECT u.full_name FROM administrative_parapheur_etapes e JOIN users u ON u.id = e.user_id
              WHERE e.parapheur_id = p.id AND e.type = 'signature') AS signataire_nom,
            (SELECT json_agg(json_build_object('nom', u.full_name, 'le', e.decide_le) ORDER BY e.ordre)
               FROM administrative_parapheur_etapes e JOIN users u ON u.id = e.user_id
              WHERE e.parapheur_id = p.id AND e.type = 'visa') AS visas
       FROM administrative_parapheurs p
      WHERE p.entity_type = 'courrier' AND p.entity_id = $1 AND p.statut = 'signe'`,
    [id]
  );
  return { courrier: rows[0], entete, signature: sig[0] || null };
}

/** Génère le PDF de la lettre et le joint au courrier (catégorie « lettre »),
 * en remplaçant la version précédente. Renvoie true si une version a été remplacée. */
export async function joindreLettrePdf(courrierId, userId) {
  const data = await chargerCourrierLettre(courrierId);
  const pdf = await genererLettrePdf(data);
  const nomFichier = `${randomUUID()}.pdf`;
  await writeFile(join(UPLOAD_DIR, nomFichier), pdf);
  const anciennes = await withTransaction(async (client) => {
    const { rows: old } = await client.query(
      `DELETE FROM pieces_jointes WHERE module_code = 'administrative' AND entity_type = 'courrier'
         AND entity_id = $1 AND categorie = 'lettre' RETURNING chemin_stockage`,
      [String(courrierId)]
    );
    await client.query(
      `INSERT INTO pieces_jointes (module_code, entity_type, entity_id, nom_original, chemin_stockage, type_mime, taille_octets, uploaded_by, categorie)
       VALUES ('administrative','courrier',$1,$2,$3,'application/pdf',$4,$5,'lettre')`,
      [String(courrierId), `Lettre ${data.courrier.numero}${data.signature ? ' (signée)' : ''}.pdf`, nomFichier, pdf.length, userId]
    );
    return old;
  });
  await Promise.all(anciennes.map((o) => unlink(join(UPLOAD_DIR, o.chemin_stockage)).catch(() => {})));
  return anciennes.length > 0;
}

/** Valeurs des champs {{...}} pour un courrier. `surcharges` : valeurs du
 * formulaire non encore enregistrées (signataire choisi, etc.). */
export function variablesCourrier({ courrier, entete }, surcharges = {}) {
  return {
    correspondant: courrier.correspondant,
    objet: courrier.objet,
    numero: courrier.numero,
    date: dateLongue(new Date()),
    entreprise: entete?.nom_legal || 'Headquarters',
    signataire: surcharges.signataire ?? courrier.signataire_nom ?? '',
    signataire_titre: surcharges.signataire_titre ?? courrier.lettre_signataire_titre ?? '',
    reference_origine: courrier.orig_numero ? `n° ${courrier.orig_numero}` : '',
    date_origine: courrier.orig_date ? dateLongue(courrier.orig_date) : '',
    objet_origine: courrier.orig_objet || courrier.objet,
  };
}

/** Remplace les {{champ}} connus ; un champ inconnu est laissé tel quel pour
 * être repéré à la relecture. */
export function remplirModele(texte, vars) {
  return (texte || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (tout, cle) => (cle in vars ? String(vars[cle] ?? '') : tout));
}

/** Accusé de réception d'un courrier entrant (reçu à remettre au déposant). */
export async function genererAccusePdf(courrierId) {
  const { rows } = await query(
    `SELECT c.*, u.full_name AS enregistre_par,
            (SELECT count(*)::int FROM pieces_jointes p WHERE p.module_code = 'administrative'
               AND p.entity_type = 'courrier' AND p.entity_id = c.id::text) AS nb_pieces
       FROM administrative_courrier c LEFT JOIN users u ON u.id = c.created_by
      WHERE c.id = $1`,
    [courrierId]
  );
  const c = rows[0];
  const { rows: rep } = await query('SELECT * FROM parametres_representations WHERE est_defaut = true LIMIT 1');
  let entete = rep[0];
  if (!entete) entete = (await query('SELECT * FROM parametres_entreprise WHERE id = 1')).rows[0] || {};

  return new Promise((resolve, reject) => {
    const doc = newDocument();
    const chunks = [];
    doc.on('data', (b) => chunks.push(b));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const enregistreLe = new Date(c.created_at);
    drawLetterhead(doc, entete, {
      titre: 'ACCUSÉ DE RÉCEPTION',
      numero: `N° d'arrivée : ${c.numero}`,
      date: `Reçu le ${enregistreLe.toLocaleDateString('fr-FR')} à ${enregistreLe.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`,
    });

    const lignes = [
      ['Expéditeur', c.correspondant],
      ['Objet', c.confidentiel ? 'Pli confidentiel' : c.objet],
      ['Date du courrier', new Date(c.date_courrier).toLocaleDateString('fr-FR')],
      ['Mode de transmission', c.mode_transmission || '—'],
      ['Pièces numérisées', c.nb_pieces ? String(c.nb_pieces) : '—'],
      ['Enregistré par', c.enregistre_par || '—'],
    ];
    doc.moveDown(0.5);
    for (const [label, valeur] of lignes) {
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#555').text(label, 50, y, { width: 150 });
      doc.font('Helvetica').fontSize(11).fillColor('#000').text(valeur, 200, y, { width: 345 });
      doc.moveDown(0.6);
    }

    doc.moveDown(1);
    doc.font('Helvetica').fontSize(10).fillColor('#333').text(
      `Nous accusons réception du courrier ci-dessus, enregistré sous le numéro ${c.numero}. Merci de rappeler ce numéro dans toute correspondance relative à ce dossier.`,
      50, doc.y, { width: 495, align: 'justify' }
    );

    // Zones cachet / signature.
    doc.moveDown(2);
    const y = doc.y;
    doc.rect(50, y, 230, 90).strokeColor('#bbb').stroke();
    doc.rect(315, y, 230, 90).strokeColor('#bbb').stroke();
    doc.font('Helvetica').fontSize(9).fillColor('#888')
      .text('Cachet du service courrier', 55, y + 5, { width: 220 })
      .text('Signature du déposant', 320, y + 5, { width: 220 });
    doc.end();
  });
}

/** Produit le PDF de la lettre (Buffer). */
export function genererLettrePdf({ courrier, entete, signature = null }) {
  return new Promise((resolve, reject) => {
    const doc = newDocument();
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const lieuDate = `${courrier.lettre_lieu ? `${courrier.lettre_lieu}, le` : 'Le'} ${dateLongue(signature?.termine_le || new Date())}`;
    drawLetterhead(doc, entete, { titre: '', numero: `N/Réf : ${courrier.numero}`, date: lieuDate });

    if (courrier.confidentiel) {
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#b45309').text('CONFIDENTIEL', 50, doc.y);
      doc.fillColor('#000').moveDown(0.5);
    }
    const vRef = courrier.lettre_v_ref || courrier.orig_numero;
    if (vRef) {
      doc.font('Helvetica').fontSize(10).fillColor('#333').text(`V/Réf : ${vRef}${courrier.orig_date && !courrier.lettre_v_ref ? ` du ${new Date(courrier.orig_date).toLocaleDateString('fr-FR')}` : ''}`, 50, doc.y);
      doc.moveDown(0.5);
    }

    // Destinataire, à droite.
    const destY = doc.y + 6;
    const lignesDest = [courrier.client_contact ? `À l'attention de ${courrier.client_contact}` : null, courrier.correspondant, courrier.client_adresse]
      .filter(Boolean);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#000').text(lignesDest.join('\n'), 320, destY, { width: 225 });
    doc.y = Math.max(doc.y, destY) + 24;

    doc.font('Helvetica-Bold').fontSize(11).text(`Objet : ${courrier.objet}`, 50, doc.y, { width: 495 });
    doc.moveDown(1.2);

    doc.font('Helvetica').fontSize(11).fillColor('#111');
    const corps = (courrier.lettre_corps || '').trim();
    for (const paragraphe of corps.split(/\n{2,}/)) {
      doc.text(paragraphe.replace(/\n/g, ' ').trim(), 50, doc.y, { width: 495, align: 'justify', lineGap: 2 });
      doc.moveDown(0.8);
    }

    // Signature, à droite.
    doc.moveDown(1.5);
    const sigY = doc.y;
    if (courrier.lettre_signataire_titre) {
      doc.font('Helvetica-Bold').fontSize(11).text(courrier.lettre_signataire_titre, 300, sigY, { width: 245, align: 'center' });
    }
    if (signature) {
      // Cachet de signature électronique à la place de la signature manuscrite.
      const y = doc.y + 8;
      doc.roundedRect(320, y, 205, 46, 4).lineWidth(0.8).strokeColor('#1e3a8a').stroke();
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#1e3a8a')
        .text('SIGNÉ ÉLECTRONIQUEMENT', 320, y + 7, { width: 205, align: 'center' });
      doc.font('Helvetica').fontSize(8)
        .text(`le ${dateLongue(signature.termine_le)} à ${new Date(signature.termine_le).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`, 320, y + 19, { width: 205, align: 'center' })
        .text(`Code de vérification : ${signature.code_verification}`, 320, y + 30, { width: 205, align: 'center' });
      doc.fillColor('#000').strokeColor('#000');
      doc.font('Helvetica').fontSize(11).text(signature.signataire_nom || courrier.signataire_nom || '', 300, y + 54, { width: 245, align: 'center' });
      if (signature.visas?.length) {
        doc.font('Helvetica').fontSize(8).fillColor('#64748b')
          .text(`Visas : ${signature.visas.map((v) => `${v.nom} (${new Date(v.le).toLocaleDateString('fr-FR')})`).join(', ')}`, 50, doc.y + 18, { width: 495 });
        doc.fillColor('#000');
      }
    } else if (courrier.signataire_nom) {
      doc.font('Helvetica').fontSize(11).text(courrier.signataire_nom, 300, doc.y + 55, { width: 245, align: 'center' });
    }
    doc.end();
  });
}
