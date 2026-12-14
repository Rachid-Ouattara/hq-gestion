import { createHash } from 'node:crypto';
import { badRequest } from '../../lib/http.js';

/** Circuit en cours ou signé d'un document (au plus un), ou null. */
export async function circuitActif(db, entityType, entityId) {
  const { rows } = await db.query(
    `SELECT * FROM administrative_parapheurs
      WHERE entity_type = $1 AND entity_id::text = $2 AND statut IN ('en_cours', 'signe')`,
    [entityType, String(entityId)]
  );
  return rows[0] || null;
}

/** Refuse la modification d'un document en cours de signature ou signé. */
export async function verifierModifiable(db, entityType, entityId) {
  const c = await circuitActif(db, entityType, entityId);
  if (c?.statut === 'en_cours') throw badRequest('Document en cours de signature dans le parapheur : annulez le circuit pour le modifier');
  if (c?.statut === 'signe') throw badRequest('Document signé : la Direction doit annuler la signature avant toute modification');
}

/** Document soumis au parapheur : numéro, objet et contenu à sceller. */
export async function chargerDocument(db, entityType, entityId) {
  if (entityType === 'courrier') {
    const { rows } = await db.query(
      `SELECT id, numero, objet, correspondant, sens, statut, validation_statut, lettre_corps,
              lettre_signataire_titre, lettre_lieu, lettre_v_ref, confidentiel, created_by
         FROM administrative_courrier WHERE id::text = $1`,
      [String(entityId)]
    );
    return rows[0] || null;
  }
  const { rows } = await db.query(
    'SELECT id, numero, objet, contenu, date_note, statut, created_by FROM administrative_notes WHERE id::text = $1',
    [String(entityId)]
  );
  return rows[0] || null;
}

/** Empreinte SHA-256 du contenu signé (sert au contrôle d'intégrité). */
export function empreinte(entityType, doc, signataireId) {
  const contenu = entityType === 'courrier'
    ? [doc.numero, doc.objet, doc.correspondant, doc.lettre_corps, doc.lettre_signataire_titre, doc.lettre_lieu, doc.lettre_v_ref, signataireId]
    : [doc.numero, doc.objet, doc.contenu, doc.date_note instanceof Date ? doc.date_note.toISOString().slice(0, 10) : doc.date_note, signataireId];
  return createHash('sha256').update(JSON.stringify(contenu.map((v) => v ?? ''))).digest('hex');
}

/** Code court, lisible et imprimable, tiré de l'empreinte et du circuit. */
export function codeVerification(hash, parapheurId) {
  const h = createHash('sha256').update(`${hash}:${parapheurId}`).digest('hex').toUpperCase();
  return `${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`;
}
