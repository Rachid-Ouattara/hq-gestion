import { copyFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { badRequest } from '../../lib/http.js';
import { UPLOAD_DIR, unlink } from '../attachments/storage.js';

/**
 * Transforme une école ciblée en école partenaire (rapport ERP §6.1).
 *
 * Reprend toutes les informations saisies pendant la prospection (nom, ville,
 * pays, adresse, contact, notes) et recopie ses photos/pièces jointes — celles
 * de la fiche et celles des rapports de visite — dans le dossier partenaire.
 * Les fichiers sont physiquement dupliqués pour que la suppression d'un côté
 * n'affecte jamais l'autre. Les rapports de visite restent rattachés à l'école
 * ciblée et sont consultables depuis la fiche partenaire (lien
 * `ecole_partenaire_id`).
 *
 * Doit être appelée dans une transaction, sur une ligne verrouillée
 * (`SELECT … FOR UPDATE`). Renvoie l'école partenaire créée.
 */
export async function convertirEnPartenaire(client, cible, userId) {
  if (cible.ecole_partenaire_id) throw badRequest('Cette école cible a déjà été convertie');
  if (!cible.ville) throw badRequest('Renseignez la ville de l\'école avant de la déclarer partenaire');

  const { rows: fe } = await client.query(
    `INSERT INTO formation_ecoles (nom, ville, pays, adresse, contact_nom, contact_telephone, contact_email,
                                   statut_partenariat, date_debut_partenariat, notes, created_by)
     VALUES ($1,$2,COALESCE($3,'Burkina Faso'),$4,$5,$6,$7,'actif',CURRENT_DATE,$8,$9)
     RETURNING *`,
    [cible.nom, cible.ville, cible.pays || null, cible.adresse || null, cible.contact_nom, cible.contact_telephone,
      cible.contact_email, cible.notes, userId]
  );
  const ecole = fe[0];

  await client.query(
    'UPDATE prospection_ecoles_cibles SET ecole_partenaire_id = $2, updated_at = now() WHERE id = $1',
    [cible.id, ecole.id]
  );

  const { rows: pjs } = await client.query(
    `SELECT p.* FROM pieces_jointes p
      WHERE p.module_code = 'prospection'
        AND ((p.entity_type = 'ecole_cible' AND p.entity_id = $1)
          OR (p.entity_type = 'rapport' AND p.entity_id IN
                (SELECT id::text FROM prospection_rapports WHERE ecole_cible_id = $2)))
      ORDER BY p.created_at ASC`,
    [String(cible.id), cible.id]
  );

  const copies = [];
  try {
    for (const pj of pjs) {
      const nouveauNom = `${randomUUID()}${extname(pj.chemin_stockage)}`;
      try {
        await copyFile(join(UPLOAD_DIR, pj.chemin_stockage), join(UPLOAD_DIR, nouveauNom));
      } catch {
        continue; // fichier absent du disque : on n'interrompt pas la conversion
      }
      copies.push(nouveauNom);
      await client.query(
        `INSERT INTO pieces_jointes (module_code, entity_type, entity_id, nom_original, chemin_stockage, type_mime, taille_octets, uploaded_by, categorie)
         VALUES ('formation','ecole',$1,$2,$3,$4,$5,$6,'Prospection')`,
        [String(ecole.id), pj.nom_original, nouveauNom, pj.type_mime, pj.taille_octets, pj.uploaded_by]
      );
    }
  } catch (err) {
    // La transaction sera annulée : ne pas laisser de copies orphelines.
    await Promise.all(copies.map((f) => unlink(join(UPLOAD_DIR, f)).catch(() => {})));
    throw err;
  }

  return { ...ecole, pieces_jointes_copiees: copies.length };
}
