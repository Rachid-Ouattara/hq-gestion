import { query } from '../db/pool.js';
import { badRequest, notFound } from './http.js';
import { MODULE_CODES } from '../modules/business/registry.js';

/**
 * Moteur de validation générique et découplé (RG-GEN-03).
 * N'importe quelle entité métier (bon de commande, dépense, devis, congé...)
 * peut être soumise à validation sans coupler sa table au workflow.
 *
 * Par défaut (aucune ligne dans `validation_circuits` pour ce module/type),
 * le comportement est celui d'origine : une seule validation à un niveau,
 * décidée par quiconque a la permission `validate` du module. Un circuit
 * configuré ajoute des niveaux (hiérarchique ou par rôle) : le moteur ne
 * connaît aucune table métier — la résolution d'un niveau hiérarchique est
 * fournie par l'appelant via `resolveHierarchique`.
 */

async function chargerCircuit({ moduleCode, entityType, typeCle }) {
  const { rows } = await query(
    `SELECT * FROM validation_circuits
      WHERE module_code = $1 AND entity_type = $2 AND (type_cle = $3 OR type_cle IS NULL)
      ORDER BY niveau ASC`,
    [moduleCode, entityType, typeCle]
  );
  if (rows.length === 0) return [];
  const specifiques = rows.filter((r) => r.type_cle !== null);
  return specifiques.length > 0 ? specifiques : rows.filter((r) => r.type_cle === null);
}

// Calcule le valideur d'un niveau donné ; pour un niveau hiérarchique sans
// valideur disponible (pas de responsable, ou responsable sans compte), on
// avance automatiquement au niveau suivant plutôt que de bloquer la demande.
async function resoudreAPartirDe(circuit, niveauDepart, resolveHierarchique) {
  for (const etape of circuit) {
    if (etape.niveau < niveauDepart) continue;
    if (etape.mode === 'role') {
      return { niveau: etape.niveau, valideur_role_code: etape.role_code, valideur_employe_id: null };
    }
    const valideur = resolveHierarchique ? await resolveHierarchique({ niveau: etape.niveau }) : null;
    if (valideur) {
      return { niveau: etape.niveau, valideur_employe_id: valideur.employeId, valideur_role_code: null };
    }
    // pas de valideur hiérarchique disponible à ce niveau : on saute au suivant
  }
  return null; // tous les niveaux restants sont sautés : validation automatique
}

export async function submitForValidation({ moduleCode, entityType, entityId, userId, typeCle = null, resolveHierarchique }) {
  if (!MODULE_CODES.includes(moduleCode)) throw badRequest('Module inconnu');

  const circuit = await chargerCircuit({ moduleCode, entityType, typeCle });
  if (circuit.length === 0) {
    const { rows } = await query(
      `INSERT INTO validations (module_code, entity_type, entity_id, status, requested_by, niveau_total)
       VALUES ($1,$2,$3,'submitted',$4,1)
       RETURNING *`,
      [moduleCode, entityType, String(entityId), userId]
    );
    return rows[0];
  }

  const niveauTotal = circuit[circuit.length - 1].niveau;
  const resolu = await resoudreAPartirDe(circuit, circuit[0].niveau, resolveHierarchique);

  if (!resolu) {
    // Aucun niveau résolvable (ex. aucun responsable hiérarchique nulle part
    // dans la chaîne) : validation automatique, rien à soumettre.
    const { rows } = await query(
      `INSERT INTO validations (module_code, entity_type, entity_id, status, requested_by, decided_at, niveau_total, niveau_courant, type_cle)
       VALUES ($1,$2,$3,'validated',$4,now(),$5,$5,$6)
       RETURNING *`,
      [moduleCode, entityType, String(entityId), userId, niveauTotal, typeCle]
    );
    return rows[0];
  }

  const { rows } = await query(
    `INSERT INTO validations
       (module_code, entity_type, entity_id, status, requested_by, niveau_total, niveau_courant, type_cle, valideur_employe_id, valideur_role_code)
     VALUES ($1,$2,$3,'submitted',$4,$5,$6,$7,$8,$9)
     RETURNING *`,
    [moduleCode, entityType, String(entityId), userId, niveauTotal, resolu.niveau, typeCle, resolu.valideur_employe_id, resolu.valideur_role_code]
  );
  return rows[0];
}

export async function decideValidation({ validationId, decision, userId, comment, resolveHierarchique }) {
  if (!['validated', 'rejected'].includes(decision)) {
    throw badRequest("La décision doit être 'validated' ou 'rejected'");
  }
  const { rows: current } = await query('SELECT * FROM validations WHERE id = $1 AND status = $2', [validationId, 'submitted']);
  if (!current[0]) throw notFound('Demande de validation introuvable ou déjà traitée');
  const v = current[0];

  await query(
    `INSERT INTO validations_etapes (validation_id, niveau, decision, decided_by, comment)
     VALUES ($1,$2,$3,$4,$5)`,
    [v.id, v.niveau_courant, decision, userId, comment || null]
  );

  if (decision === 'rejected' || v.niveau_courant >= v.niveau_total) {
    const { rows } = await query(
      `UPDATE validations SET status = $2, decided_by = $3, decided_at = now(), comment = $4
        WHERE id = $1 RETURNING *`,
      [v.id, decision, userId, comment || null]
    );
    return { ...rows[0], fully_validated: decision === 'validated' };
  }

  const circuit = await chargerCircuit({ moduleCode: v.module_code, entityType: v.entity_type, typeCle: v.type_cle });
  const resolu = await resoudreAPartirDe(circuit, v.niveau_courant + 1, resolveHierarchique);

  if (!resolu) {
    const { rows } = await query(
      `UPDATE validations SET status = 'validated', decided_by = $2, decided_at = now(), comment = $3
        WHERE id = $1 RETURNING *`,
      [v.id, userId, comment || null]
    );
    return { ...rows[0], fully_validated: true };
  }

  const { rows } = await query(
    `UPDATE validations
        SET niveau_courant = $2, valideur_employe_id = $3, valideur_role_code = $4,
            nombre_relances = 0, derniere_relance_at = NULL
      WHERE id = $1 RETURNING *`,
    [v.id, resolu.niveau, resolu.valideur_employe_id, resolu.valideur_role_code]
  );
  return { ...rows[0], fully_validated: false };
}

export async function listPending({ moduleCode } = {}) {
  const params = [];
  let where = "WHERE v.status = 'submitted'";
  if (moduleCode) {
    params.push(moduleCode);
    where += ` AND v.module_code = $${params.length}`;
  }
  const { rows } = await query(
    `SELECT v.*, u.full_name AS requested_by_name
       FROM validations v
       LEFT JOIN users u ON u.id = v.requested_by
       ${where}
       ORDER BY v.requested_at ASC`,
    params
  );
  return rows;
}

export async function getEntityStatus({ moduleCode, entityType, entityId }) {
  const { rows } = await query(
    `SELECT * FROM validations
      WHERE module_code = $1 AND entity_type = $2 AND entity_id = $3
      ORDER BY requested_at DESC LIMIT 1`,
    [moduleCode, entityType, String(entityId)]
  );
  return rows[0] || null;
}
