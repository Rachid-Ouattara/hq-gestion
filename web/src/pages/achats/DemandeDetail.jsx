import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Send, ShoppingCart, UserCheck, XCircle } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { DEMANDE_STATUS } from './statusMaps.js';

const HISTO_LABEL = {
  create: 'Demande créée',
  update: 'Demande modifiée',
  submit: 'Soumise à validation',
  assign: 'Affectée',
  validate: 'Validée par la Direction',
  reject: 'Rejetée par la Direction',
};

export default function DemandeDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const [demande, setDemande] = useState(null);
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');

  const [options, setOptions] = useState({ utilisateurs: [], services: [] });
  const [editAffectation, setEditAffectation] = useState(false);
  const [responsableId, setResponsableId] = useState('');
  const [serviceId, setServiceId] = useState('');

  const canSubmit = can('achats', 'create');
  const canDecide = can('achats', 'validate');
  const canAssign = can('achats', 'update');

  const load = useCallback(() => {
    get(`/achats/demandes/${id}`)
      .then((d) => {
        setDemande(d);
        setResponsableId(d.responsable_id || '');
        setServiceId(d.service_id || '');
      })
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (canAssign) get('/achats/demandes/affectation-options').then(setOptions).catch(() => {});
  }, [canAssign]);

  const affecter = async () => {
    try {
      await post(`/achats/demandes/${id}/affecter`, { responsable_id: responsableId, service_id: serviceId });
      setEditAffectation(false);
      toast.success('Demande affectée');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const soumettre = async () => {
    try {
      await post(`/achats/demandes/${id}/soumettre`, {});
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const decider = async (decision) => {
    try {
      await post(`/achats/demandes/${id}/decider`, { decision, comment });
      setComment('');
      toast.success(decision === 'validated' ? 'Validé' : 'Rejeté');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const creerBon = () => navigate(`/modules/achats/bons?demande_id=${id}`);

  if (!demande) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  return (
    <div>
      <button onClick={() => navigate('/modules/achats/demandes')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue">
        <ArrowLeft size={16} /> Retour aux demandes
      </button>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-hq-blue">{demande.numero}</h1>
            <StatusBadge status={demande.statut} map={DEMANDE_STATUS} />
          </div>
          <p className="text-sm text-slate-500">{demande.objet}</p>
        </div>
        <div className="flex gap-2">
          {demande.statut === 'brouillon' && canSubmit && (
            <button className="btn-accent" onClick={soumettre}>
              <Send size={16} /> Soumettre à validation
            </button>
          )}
          {demande.statut === 'validee' && canSubmit && (
            <button className="btn-primary" onClick={creerBon}>
              <ShoppingCart size={16} /> Créer un bon de commande
            </button>
          )}
        </div>
      </header>

      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Articles / services</h2>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2">Désignation</th>
                <th className="py-2">Qté</th>
                <th className="py-2">Unité</th>
                <th className="py-2">Prix estimé</th>
                <th className="py-2 text-right">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {demande.lignes.map((l) => (
                <tr key={l.id}>
                  <td className="py-2">{l.designation}</td>
                  <td className="py-2">{l.quantite}</td>
                  <td className="py-2">{l.unite || '—'}</td>
                  <td className="py-2">{Number(l.prix_estime_unitaire).toLocaleString('fr-FR')}</td>
                  <td className="py-2 text-right">{Number(l.montant_estime).toLocaleString('fr-FR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-right text-sm font-semibold text-slate-700">
            Total estimé : {Number(demande.montant_estime).toLocaleString('fr-FR', { minimumFractionDigits: 2 })}
          </p>

          {demande.justification && (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Justification</h3>
              <p className="text-sm text-slate-600">{demande.justification}</p>
            </div>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Suivi</h2>
          <p className="text-sm text-slate-600">Demandeur : {demande.demandeur_nom || '—'}</p>
          {demande.validation && (
            <p className="mt-1 text-xs text-slate-400">
              Soumise le {new Date(demande.validation.requested_at).toLocaleDateString('fr-FR')}
            </p>
          )}

          <div className="mt-4 rounded-lg border border-slate-200 p-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Affectée à</p>
              {canAssign && demande.statut !== 'rejetee' && !editAffectation && (
                <button className="text-xs font-medium text-hq-blue hover:underline" onClick={() => setEditAffectation(true)}>
                  {demande.responsable_id || demande.service_id ? 'Modifier' : 'Affecter'}
                </button>
              )}
            </div>
            {!editAffectation && (
              demande.responsable_id || demande.service_id ? (
                <div className="mt-1 text-sm text-slate-700">
                  {demande.responsable_nom && <p className="font-medium">{demande.responsable_nom}</p>}
                  {demande.service_nom && <p className="text-slate-500">{demande.service_nom}</p>}
                  {demande.affectee_le && (
                    <p className="mt-1 text-xs text-slate-400">
                      le {new Date(demande.affectee_le).toLocaleDateString('fr-FR')}
                      {demande.affectee_par_nom ? ` par ${demande.affectee_par_nom}` : ''}
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-sm text-amber-600">Non affectée</p>
              )
            )}
            {editAffectation && (
              <div className="mt-2 space-y-2">
                <div>
                  <label className="label">Responsable</label>
                  <select className="input" value={responsableId} onChange={(e) => setResponsableId(e.target.value)}>
                    <option value="">— Aucun —</option>
                    {options.utilisateurs.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Service</label>
                  <select className="input" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                    <option value="">— Aucun —</option>
                    {options.services.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
                  </select>
                </div>
                <div className="flex gap-2">
                  <button className="btn-primary flex-1" onClick={affecter} disabled={!responsableId && !serviceId}>
                    <UserCheck size={16} /> Enregistrer
                  </button>
                  <button className="btn-ghost" onClick={() => setEditAffectation(false)}>Annuler</button>
                </div>
              </div>
            )}
          </div>

          {demande.statut === 'soumise' && canDecide && (
            <div className="mt-4 space-y-2">
              <label className="label">Commentaire (optionnel)</label>
              <textarea className="input" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
              <div className="flex gap-2">
                <button className="btn flex-1 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => decider('validated')}>
                  <CheckCircle2 size={16} /> Valider
                </button>
                <button className="btn flex-1 border border-slate-300 text-slate-600 hover:bg-slate-50" onClick={() => decider('rejected')}>
                  <XCircle size={16} /> Rejeter
                </button>
              </div>
            </div>
          )}

          {demande.validation?.comment && (
            <div className="mt-4 rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Commentaire de la Direction</p>
              <p className="mt-1 text-sm text-slate-600">{demande.validation.comment}</p>
            </div>
          )}

          {(demande.historique?.length > 0 || demande.bons?.length > 0) && (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Historique du traitement</p>
              <ol className="space-y-2 border-l border-slate-200 pl-3">
                {demande.historique?.map((h, i) => (
                  <li key={i} className="text-xs">
                    <p className="font-medium text-slate-700">{HISTO_LABEL[h.action] || h.action}</p>
                    <p className="text-slate-400">
                      {new Date(h.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                      {h.user_nom ? ` · ${h.user_nom}` : ''}
                    </p>
                  </li>
                ))}
                {demande.bons?.map((b) => (
                  <li key={b.id} className="text-xs">
                    <button className="font-medium text-hq-blue hover:underline" onClick={() => navigate(`/modules/achats/bons/${b.id}`)}>
                      Bon de commande {b.numero}
                    </button>
                    <p className="text-slate-400">{new Date(b.created_at).toLocaleDateString('fr-FR')}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
