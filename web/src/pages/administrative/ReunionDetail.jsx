import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FileText, Plus, Save, Send } from 'lucide-react';
import { get, ouvrirPdf, patch, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import ActionsTable from './ActionsTable.jsx';
import { AGENDA_STATUT } from './statusMaps.js';

const ACTION_VIDE = { libelle: '', responsable_id: '', echeance: '' };

/** Réunion de l'agenda : compte rendu (rédaction, diffusion, PDF) et actions décidées. */
export default function ReunionDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can, user } = useAuth();
  const toast = useToast();
  const canUpdate = can('administrative', 'update');
  const estPersonnel = ['admin', 'secretaire', 'direction'].includes(user?.role);
  const [reunion, setReunion] = useState(null);
  const [error, setError] = useState('');
  const [cr, setCr] = useState('');
  const [crModifie, setCrModifie] = useState(false);
  const [personnes, setPersonnes] = useState([]);
  const [action, setAction] = useState(ACTION_VIDE);

  const load = useCallback(() => {
    get(`/administrative/agenda/${id}/reunion`)
      .then((r) => { setReunion(r); setCr(r.compte_rendu || ''); setCrModifie(false); })
      .catch((e) => setError(e.message));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (canUpdate) get('/administrative/agenda/participants-disponibles').then(setPersonnes).catch(() => {});
  }, [canUpdate]);

  const enregistrerCr = async () => {
    try {
      const r = await patch(`/administrative/agenda/${id}/compte-rendu`, { compte_rendu: cr });
      setReunion(r); setCrModifie(false);
      toast.success('Compte rendu enregistré');
      return true;
    } catch (e) {
      toast.error(e.message);
      return false;
    }
  };

  const diffuser = async () => {
    if (crModifie && !(await enregistrerCr())) return;
    if (!window.confirm('Diffuser le compte rendu aux participants et aux responsables d’actions ?')) return;
    try {
      const r = await post(`/administrative/agenda/${id}/compte-rendu/diffuser`, {});
      toast.success(`Compte rendu diffusé à ${r.diffuse_a} personne${r.diffuse_a > 1 ? 's' : ''}`);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const imprimer = async () => {
    if (crModifie && canUpdate && !(await enregistrerCr())) return;
    try {
      await ouvrirPdf(`/administrative/agenda/${id}/compte-rendu/pdf`, 'compte-rendu.pdf');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const ajouterAction = async () => {
    try {
      await post(`/administrative/agenda/${id}/actions`, action);
      setAction(ACTION_VIDE);
      toast.success('Action ajoutée — le responsable est notifié');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!reunion) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  const ouvertes = reunion.actions.filter((a) => ['a_faire', 'en_cours'].includes(a.statut)).length;

  return (
    <div>
      <button
        onClick={() => navigate(estPersonnel ? '/modules/administrative/agenda' : '/modules/rh/mes-actions')}
        className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue"
      >
        <ArrowLeft size={16} /> {estPersonnel ? "Retour à l'agenda" : 'Retour à mes actions'}
      </button>

      <header className="mb-6">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-hq-blue">{reunion.titre}</h1>
          <StatusBadge status={reunion.statut} map={AGENDA_STATUT} />
        </div>
        <p className="text-sm text-slate-500">
          {new Date(reunion.date_debut).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' })}
          {reunion.lieu ? ` · ${reunion.lieu}` : ''}
        </p>
        {reunion.participants_internes.length > 0 && (
          <p className="mt-1 text-sm text-slate-500">Participants : {reunion.participants_internes.map((p) => p.full_name).join(', ')}</p>
        )}
      </header>

      <section className="card mb-6 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Compte rendu</h2>
          <p className="text-xs text-slate-400">
            {reunion.compte_rendu_le && `Rédigé par ${reunion.compte_rendu_par_nom || '—'}, le ${new Date(reunion.compte_rendu_le).toLocaleDateString('fr-FR')}`}
            {reunion.compte_rendu_diffuse_le && ` · diffusé le ${new Date(reunion.compte_rendu_diffuse_le).toLocaleDateString('fr-FR')}`}
          </p>
        </div>
        {canUpdate ? (
          <textarea
            className="input font-serif leading-relaxed"
            rows={12}
            placeholder={'Points abordés, décisions prises…\n\nLaissez une ligne vide entre deux paragraphes.'}
            value={cr}
            onChange={(e) => { setCr(e.target.value); setCrModifie(true); }}
          />
        ) : reunion.compte_rendu ? (
          <p className="whitespace-pre-line text-sm text-slate-700">{reunion.compte_rendu}</p>
        ) : (
          <p className="text-sm text-slate-400">Le compte rendu n'est pas encore rédigé.</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {canUpdate && (
            <button className="btn-primary" onClick={enregistrerCr} disabled={!crModifie}>
              <Save size={16} /> Enregistrer le compte rendu
            </button>
          )}
          {canUpdate && (
            <button className="btn-ghost" onClick={diffuser} disabled={!cr.trim()}>
              <Send size={16} /> Diffuser
            </button>
          )}
          <button className="btn-ghost" onClick={imprimer} disabled={!(cr.trim() || reunion.compte_rendu)}>
            <FileText size={16} /> PDF
          </button>
        </div>
      </section>

      <section className="card mb-6 p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">
          Actions décidées {reunion.actions.length > 0 && <span className="normal-case text-slate-400">· {ouvertes} en cours sur {reunion.actions.length}</span>}
        </h2>
        <ActionsTable actions={reunion.actions} onChange={load} />
        {canUpdate && (
          <div className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-[1fr_12rem_9rem_auto] sm:items-end">
            <div>
              <label className="label">Nouvelle action</label>
              <input className="input" placeholder="Ex. Envoyer le planning aux écoles" value={action.libelle} onChange={(e) => setAction({ ...action, libelle: e.target.value })} />
            </div>
            <div>
              <label className="label">Responsable</label>
              <select className="input" value={action.responsable_id} onChange={(e) => setAction({ ...action, responsable_id: e.target.value })}>
                <option value="">— Choisir —</option>
                {personnes.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Échéance</label>
              <input type="date" className="input" value={action.echeance} onChange={(e) => setAction({ ...action, echeance: e.target.value })} />
            </div>
            <button className="btn-primary" onClick={ajouterAction} disabled={action.libelle.trim().length < 3 || !action.responsable_id}>
              <Plus size={16} /> Ajouter
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
