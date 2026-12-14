import { Router } from 'express';
import { asyncHandler } from '../../lib/http.js';
import { authenticate } from '../../middleware/auth.js';
import { loadPermissions } from '../../middleware/rbac.js';
import { query } from '../../db/pool.js';
import { sqlCourrierLisible, LIBELLE_MASQUE } from '../administrative/confidentialite.js';

const router = Router();
router.use(authenticate);

// Catégories de recherche : chacune n'est exécutée que si l'appelant a le
// droit `read` sur le module d'origine — la recherche ne contourne jamais
// les permissions déjà en place, elle les recoupe.
const CATEGORIES = [
  {
    key: 'employes',
    label: 'Employés',
    moduleCode: 'rh',
    sql: `SELECT id, nom, prenom, matricule, poste
            FROM rh_employes
           WHERE nom ILIKE $1 OR prenom ILIKE $1 OR matricule ILIKE $1
           ORDER BY nom LIMIT 5`,
    toResult: (r) => ({ label: `${r.nom} ${r.prenom}`, sublabel: `${r.matricule} · ${r.poste}`, url: `/modules/rh/employes/${r.id}` }),
  },
  {
    key: 'candidats',
    label: 'Candidats',
    moduleCode: 'rh',
    sql: `SELECT id, nom, prenom, statut
            FROM rh_candidats
           WHERE nom ILIKE $1 OR prenom ILIKE $1
           ORDER BY nom LIMIT 5`,
    toResult: (r) => ({ label: `${r.nom} ${r.prenom}`, sublabel: `Candidature — ${r.statut}`, url: `/modules/rh/candidats/${r.id}` }),
  },
  {
    key: 'clients',
    label: 'Clients',
    moduleCode: 'commercial',
    sql: `SELECT id, nom, contact_nom
            FROM commercial_clients
           WHERE nom ILIKE $1
           ORDER BY nom LIMIT 5`,
    toResult: (r) => ({ label: r.nom, sublabel: r.contact_nom || 'Client', url: '/modules/commercial/clients' }),
  },
  {
    key: 'ecoles_cibles',
    label: 'Écoles ciblées',
    moduleCode: 'prospection',
    sql: `SELECT id, nom, ville
            FROM prospection_ecoles_cibles
           WHERE nom ILIKE $1
           ORDER BY nom LIMIT 5`,
    toResult: (r) => ({ label: r.nom, sublabel: r.ville || 'École ciblée', url: `/modules/prospection/ecoles-cibles/${r.id}` }),
  },
  {
    key: 'ecoles_partenaires',
    label: 'Écoles partenaires',
    moduleCode: 'formation',
    sql: `SELECT id, nom, ville, code
            FROM formation_ecoles
           WHERE nom ILIKE $1 OR code ILIKE $1
           ORDER BY nom LIMIT 5`,
    toResult: (r) => ({ label: r.nom, sublabel: [r.code, r.ville].filter(Boolean).join(' · ') || 'École partenaire', url: `/modules/formation/ecoles/${r.id}` }),
  },
  {
    key: 'documents',
    label: 'Documents administratifs',
    moduleCode: 'administrative',
    sql: `SELECT d.id, d.titre, d.numero, COALESCE(t.libelle, d.type_document) AS type_libelle
            FROM administrative_documents d
            LEFT JOIN administrative_types_documents t ON t.code = d.type_document
           WHERE d.titre ILIKE $1 OR d.numero ILIKE $1
           ORDER BY d.titre LIMIT 5`,
    toResult: (r) => ({ label: r.titre, sublabel: `${r.numero} · ${r.type_libelle}`, url: `/modules/administrative/documents/${r.id}` }),
  },
  {
    // Mêmes règles que la liste du courrier : le personnel administratif voit
    // tout le registre, les autres seulement les courriers qu'ils ont soumis ;
    // l'objet d'un courrier confidentiel illisible n'est ni cherché ni montré.
    key: 'courrier',
    label: 'Courrier',
    moduleCode: 'administrative',
    build: (user, like) => {
      const params = [like];
      const lisible = sqlCourrierLisible(user, params);
      let perimetre = '';
      if (!STAFF_ADMIN.includes(user.role_code)) {
        params.push(user.id);
        perimetre = `AND c.created_by = $${params.length}`;
      }
      return {
        text: `SELECT c.id, c.numero, c.sens, c.correspondant, c.date_courrier,
                      CASE WHEN ${lisible} THEN c.objet ELSE '${LIBELLE_MASQUE}' END AS objet
                 FROM administrative_courrier c
                WHERE (c.numero ILIKE $1 OR c.correspondant ILIKE $1 OR (c.objet ILIKE $1 AND ${lisible})) ${perimetre}
                ORDER BY c.date_courrier DESC LIMIT 5`,
        params,
      };
    },
    toResult: (r) => ({
      label: r.objet,
      sublabel: `${r.numero} · ${r.sens === 'entrant' ? 'De' : 'À'} ${r.correspondant}`,
      url: `/modules/administrative/courrier/${r.id}`,
    }),
  },
  {
    // Notes : tout pour le personnel administratif, sinon seulement les notes
    // diffusées adressées à l'utilisateur.
    key: 'notes',
    label: 'Notes de service',
    moduleCode: 'administrative',
    build: (user, like) => {
      const params = [like];
      let perimetre = '';
      if (!STAFF_ADMIN.includes(user.role_code)) {
        params.push(user.id);
        perimetre = `AND EXISTS (SELECT 1 FROM administrative_notes_destinataires d WHERE d.note_id = n.id AND d.user_id = $${params.length})`;
      }
      return {
        text: `SELECT n.id, n.numero, n.objet, n.statut FROM administrative_notes n
                WHERE (n.objet ILIKE $1 OR n.numero ILIKE $1) ${perimetre}
                ORDER BY n.created_at DESC LIMIT 5`,
        params,
      };
    },
    toResult: (r) => ({ label: r.objet, sublabel: `${r.numero}${r.statut === 'brouillon' ? ' · brouillon' : ''}`, url: `/modules/administrative/notes/${r.id}` }),
  },
];

const STAFF_ADMIN = ['admin', 'secretaire', 'direction'];

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = (req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    const like = `%${q}%`;

    const perms = await loadPermissions(req.user.role_id);
    const allowed = CATEGORIES.filter((c) => perms[c.moduleCode]?.read);

    const results = await Promise.all(
      allowed.map(async (c) => {
        const { text, params } = c.build ? c.build(req.user, like) : { text: c.sql, params: [like] };
        const { rows } = await query(text, params);
        return { key: c.key, label: c.label, items: rows.map(c.toResult) };
      })
    );

    res.json(results.filter((r) => r.items.length > 0));
  })
);

export default router;
