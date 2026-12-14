import { useState } from 'react';
import { patch } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';

export const ACTION_STATUT = {
  a_faire: { label: 'À faire', className: 'bg-slate-100 text-slate-600' },
  en_cours: { label: 'En cours', className: 'bg-hq-blue-light text-hq-blue' },
  faite: { label: 'Faite', className: 'bg-emerald-50 text-emerald-700' },
  abandonnee: { label: 'Abandonnée', className: 'bg-slate-100 text-slate-400' },
};

/**
 * Tableau d'actions de réunion. Le responsable d'une action (ou le
 * secrétariat) change son statut et laisse un commentaire en ligne.
 * `afficherReunion` : ajoute la colonne réunion (vue transverse).
 */
export default function ActionsTable({ actions, onChange, afficherReunion = false, onOuvrirReunion }) {
  const { user, can } = useAuth();
  const toast = useToast();
  const gestionnaire = can('administrative', 'update');
  const [commentaires, setCommentaires] = useState({});

  const changerStatut = async (a, statut) => {
    try {
      await patch(`/administrative/agenda/actions/${a.id}`, {
        statut,
        ...(commentaires[a.id]?.trim() ? { commentaire: commentaires[a.id].trim() } : {}),
      });
      toast.success(statut === 'faite' ? 'Action marquée faite' : 'Action mise à jour');
      onChange();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (actions.length === 0) return <p className="text-sm text-slate-400">Aucune action.</p>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wider text-slate-400">
          <tr>
            <th className="py-2 pr-3">Action</th>
            {afficherReunion && <th className="py-2 pr-3">Réunion</th>}
            <th className="py-2 pr-3">Responsable</th>
            <th className="py-2 pr-3">Échéance</th>
            <th className="py-2">Statut</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {actions.map((a) => {
            const modifiable = a.responsable_id === user?.id || gestionnaire;
            const s = ACTION_STATUT[a.statut];
            return (
              <tr key={a.id} className="align-top">
                <td className="py-2 pr-3">
                  <p className={a.statut === 'abandonnee' ? 'text-slate-400 line-through' : 'text-slate-800'}>{a.libelle}</p>
                  {a.commentaire && <p className="mt-0.5 text-xs text-slate-500">« {a.commentaire} »</p>}
                  {modifiable && ['a_faire', 'en_cours'].includes(a.statut) && (
                    <input
                      className="input mt-1 !py-1 text-xs"
                      placeholder="Commentaire (facultatif)…"
                      value={commentaires[a.id] || ''}
                      onChange={(e) => setCommentaires({ ...commentaires, [a.id]: e.target.value })}
                    />
                  )}
                </td>
                {afficherReunion && (
                  <td className="py-2 pr-3">
                    <button className="text-left text-hq-blue hover:underline" onClick={() => onOuvrirReunion?.(a.agenda_id)}>
                      {a.reunion_titre}
                    </button>
                    <p className="text-xs text-slate-400">{new Date(a.reunion_date).toLocaleDateString('fr-FR')}</p>
                  </td>
                )}
                <td className="py-2 pr-3 text-slate-700">{a.responsable_nom}</td>
                <td className="whitespace-nowrap py-2 pr-3">
                  {a.echeance ? new Date(a.echeance).toLocaleDateString('fr-FR') : '—'}
                  {a.jours_retard > 0 && (
                    <span className="ml-1 rounded-full bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-600">+{a.jours_retard} j</span>
                  )}
                </td>
                <td className="py-2">
                  {modifiable ? (
                    <select
                      className={`rounded-full border-0 px-2 py-0.5 text-xs font-medium ${s.className}`}
                      value={a.statut}
                      onChange={(e) => changerStatut(a, e.target.value)}
                      aria-label={`Statut de l'action ${a.libelle}`}
                    >
                      {Object.entries(ACTION_STATUT).map(([code, v]) => <option key={code} value={code}>{v.label}</option>)}
                    </select>
                  ) : (
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.className}`}>{s.label}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
