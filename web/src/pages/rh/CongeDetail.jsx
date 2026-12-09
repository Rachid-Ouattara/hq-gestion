import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bell, CheckCircle2, Send, XCircle } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import AttachmentsPanel from '../../components/AttachmentsPanel.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { CONGE_STATUT } from './statusMaps.js';

const DEMI_JOURNEE_LABEL = { matin: 'Matin', apres_midi: 'Après-midi' };

export default function CongeDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can, user } = useAuth();
  const toast = useToast();
  const [conge, setConge] = useState(null);
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const [selfEmployeId, setSelfEmployeId] = useState(null);
  const [rappelOpen, setRappelOpen] = useState(false);
  const [rappelMotif, setRappelMotif] = useState('');

  const isSelfService = ['formateur', 'employe'].includes(user?.role);
  const canSubmit = can('rh', 'create');
  const canDecideStaff = can('rh', 'validate');
  const canGerer = can('rh', 'update');

  const load = useCallback(() => {
    get(`/rh/conges/${id}`).then(setConge).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (isSelfService) get('/rh/employes/me').then((e) => setSelfEmployeId(e.id)).catch(() => {});
  }, [isSelfService]);

  const isOwner = conge && (canGerer || (isSelfService && selfEmployeId === conge.employe_id));
  const canDecideManager = !canDecideStaff && isSelfService && selfEmployeId && conge?.validation?.valideur_employe_id === selfEmployeId;

  const soumettre = async () => {
    try {
      await post(`/rh/conges/${id}/soumettre`, {});
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const decider = async (decision) => {
    try {
      const route = canDecideStaff ? 'decider' : 'decider-manager';
      await post(`/rh/conges/${id}/${route}`, { decision, comment });
      setComment('');
      toast.success(decision === 'validated' ? 'Validé' : 'Rejeté');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const annuler = async () => {
    if (!window.confirm('Annuler cette demande de congé ?')) return;
    try {
      await post(`/rh/conges/${id}/annuler`, {});
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const traiterAnnulation = async (action) => {
    try {
      await post(`/rh/conges/${id}/annulation/${action}`, {});
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const envoyerRappel = async () => {
    try {
      await post(`/rh/conges/${id}/rappel`, { motif: rappelMotif });
      toast.success('Rappel envoyé');
      setRappelOpen(false);
      setRappelMotif('');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!conge) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  return (
    <div>
      <button onClick={() => navigate('/modules/rh/conges')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue">
        <ArrowLeft size={16} /> Retour aux congés
      </button>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-hq-blue">{conge.numero}</h1>
            <StatusBadge status={conge.statut} map={CONGE_STATUT} />
          </div>
          <p className="text-sm text-slate-500">{conge.employe_nom} {conge.employe_prenom} — {conge.type_libelle || conge.type_absence_code}</p>
        </div>
        <div className="flex gap-2">
          {conge.statut === 'brouillon' && canSubmit && (
            <button className="btn-accent" onClick={soumettre}>
              <Send size={16} /> Soumettre à validation
            </button>
          )}
          {['brouillon', 'soumise', 'validee'].includes(conge.statut) && isOwner && (
            <button className="btn border border-slate-300 text-slate-600 hover:bg-slate-50" onClick={annuler}>
              <XCircle size={16} /> Annuler
            </button>
          )}
          {conge.statut === 'validee' && canGerer && (
            <button className="btn-ghost" onClick={() => setRappelOpen(true)}>
              <Bell size={16} /> Déclencher un rappel
            </button>
          )}
        </div>
      </header>

      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      {conge.statut === 'annulation_demandee' && canDecideStaff && (
        <div className="mb-6 flex items-center justify-between gap-3 rounded-lg bg-purple-50 px-4 py-3">
          <p className="text-sm text-purple-700">Annulation demandée par l'employé — confirmation RH requise.</p>
          <div className="flex gap-2">
            <button className="btn !py-1.5 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => traiterAnnulation('confirmer')}>Confirmer l'annulation</button>
            <button className="btn !py-1.5 border border-slate-300 text-slate-600 hover:bg-slate-50" onClick={() => traiterAnnulation('refuser')}>Refuser</button>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Détails</h2>
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-slate-400">Du</dt>
              <dd className="text-slate-700">{new Date(conge.date_debut).toLocaleDateString('fr-FR')}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Au</dt>
              <dd className="text-slate-700">{new Date(conge.date_fin).toLocaleDateString('fr-FR')}</dd>
            </div>
            {conge.demi_journee && (
              <div>
                <dt className="text-slate-400">Demi-journée</dt>
                <dd className="text-slate-700">{DEMI_JOURNEE_LABEL[conge.demi_journee] || conge.demi_journee}</dd>
              </div>
            )}
            <div>
              <dt className="text-slate-400">Nombre de jours</dt>
              <dd className="text-slate-700">{conge.nombre_jours}</dd>
            </div>
            {conge.rappel_demande_le && (
              <div className="col-span-2">
                <dt className="text-slate-400">Dernier rappel</dt>
                <dd className="text-slate-700">{new Date(conge.rappel_demande_le).toLocaleString('fr-FR')} — {conge.rappel_motif}</dd>
              </div>
            )}
          </dl>
          {conge.motif && (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Motif</h3>
              <p className="text-sm text-slate-600">{conge.motif}</p>
            </div>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Suivi</h2>
          {conge.validation && (
            <div className="space-y-1">
              <p className="text-xs text-slate-400">
                Soumise le {new Date(conge.validation.requested_at).toLocaleDateString('fr-FR')}
              </p>
              {conge.validation.status === 'submitted' && (
                <p className="text-xs text-slate-400">
                  Niveau {conge.validation.niveau_courant} / {conge.validation.niveau_total}
                  {conge.validateurLabel ? ` — en attente de ${conge.validateurLabel}` : ''}
                </p>
              )}
            </div>
          )}

          {conge.validation?.status === 'submitted' && (canDecideStaff || canDecideManager) && (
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

          {conge.validation?.comment && (
            <div className="mt-4 rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Commentaire</p>
              <p className="mt-1 text-sm text-slate-600">{conge.validation.comment}</p>
            </div>
          )}
        </section>
      </div>

      <div className="mt-6">
        <AttachmentsPanel moduleCode="rh" entityType="conge" entityId={conge.id} canUpload canDelete={isOwner} />
      </div>

      <SlideOver open={rappelOpen} onClose={() => setRappelOpen(false)} title="Déclencher un rappel">
        <div className="space-y-3">
          <p className="text-sm text-slate-500">Un message sera envoyé à l'employé pour lui demander de reprendre contact.</p>
          <div>
            <label className="label">Motif</label>
            <textarea className="input" rows={3} value={rappelMotif} onChange={(e) => setRappelMotif(e.target.value)} />
          </div>
          <button className="btn-primary w-full" onClick={envoyerRappel} disabled={rappelMotif.trim().length < 3}>
            Envoyer le rappel
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
