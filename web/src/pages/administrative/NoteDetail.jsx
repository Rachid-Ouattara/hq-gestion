import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BellRing, CheckCheck } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import AttachmentsPanel from '../../components/AttachmentsPanel.jsx';
import { NOTE_STATUT } from './statusMaps.js';
import CircuitSignature from './CircuitSignature.jsx';

export default function NoteDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can, user } = useAuth();
  const estPersonnel = ['admin', 'secretaire', 'direction'].includes(user?.role);
  const toast = useToast();
  const [note, setNote] = useState(null);
  const [error, setError] = useState('');

  const canUpdate = can('administrative', 'update');

  const load = useCallback(() => {
    get(`/administrative/notes/${id}`).then(setNote).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const diffuser = async () => {
    if (!window.confirm('Diffuser cette note ? Elle ne pourra plus être modifiée après diffusion.')) return;
    try {
      const res = await post(`/administrative/notes/${id}/diffuser`, {});
      toast.success(`Note diffusée à ${res.nb_destinataires} personne${res.nb_destinataires > 1 ? 's' : ''}`);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const [relanceEnCours, setRelanceEnCours] = useState(false);
  const relancer = async () => {
    setRelanceEnCours(true);
    try {
      const res = await post(`/administrative/notes/${id}/relancer`, {});
      toast.success(`${res.relances} relance${res.relances > 1 ? 's' : ''} envoyée${res.relances > 1 ? 's' : ''}`);
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setRelanceEnCours(false);
    }
  };

  const liste = note?.destinataires_liste || [];
  const nbLus = liste.filter((d) => d.lu_le).length;

  if (!note) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  return (
    <div>
      <button onClick={() => navigate(estPersonnel ? '/modules/administrative/notes' : '/modules/rh/mes-notes')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue">
        <ArrowLeft size={16} /> {estPersonnel ? 'Retour aux notes' : 'Retour à mes notes de service'}
      </button>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-hq-blue">{note.objet}</h1>
            <StatusBadge status={note.statut} map={NOTE_STATUT} />
          </div>
          <p className="text-sm text-slate-500">{note.numero} · {new Date(note.date_note).toLocaleDateString('fr-FR')}</p>
        </div>
        {note.statut === 'brouillon' && canUpdate && note.parapheur_statut !== 'en_cours' && (
          <button className="btn-primary" onClick={diffuser}>Diffuser</button>
        )}
      </header>

      {note.lu_par_moi_le && (
        <p className="mb-4 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          <CheckCheck size={16} /> Accusé de lecture enregistré le {new Date(note.lu_par_moi_le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}.
        </p>
      )}

      <section className="card mb-6 p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Destinataires</h2>
        <p className="text-sm text-slate-700">{note.destinataires || 'Non précisé'}</p>

        {note.statut === 'diffusee' && liste.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-700">
                Accusés de lecture : {nbLus}/{liste.length}
              </p>
              {canUpdate && nbLus < liste.length && (
                <button className="btn-ghost !py-1.5 text-xs" onClick={relancer} disabled={relanceEnCours}>
                  <BellRing size={14} /> {relanceEnCours ? 'Envoi…' : (liste.length - nbLus === 1 ? 'Relancer le non-lecteur' : `Relancer les ${liste.length - nbLus} non-lecteurs`)}
                </button>
              )}
            </div>
            <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((nbLus / liste.length) * 100)}%` }} />
            </div>
            <ul className="divide-y divide-slate-100 text-sm">
              {liste.map((d) => (
                <li key={d.user_id} className="flex items-center justify-between py-1.5">
                  <span className="text-slate-700">{d.full_name}</span>
                  {d.lu_le ? (
                    <span className="text-xs text-emerald-700">
                      Lu le {new Date(d.lu_le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">
                      Non lu{d.relance_le ? ` · relancé le ${new Date(d.relance_le).toLocaleDateString('fr-FR')}` : ''}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="card mb-6 p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Contenu</h2>
        <p className="whitespace-pre-line text-sm text-slate-600">{note.contenu}</p>
      </section>

      {estPersonnel && (note.statut === 'brouillon' || note.parapheur_statut) && (
        <section className="card mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Visa et signature</h2>
          <CircuitSignature entityType="note" entityId={id} peutLancer={note.statut === 'brouillon'} onChange={load} />
        </section>
      )}

      <AttachmentsPanel moduleCode="administrative" entityType="note" entityId={id} canUpload={estPersonnel && note.statut === 'brouillon'} canDelete={estPersonnel && note.statut === 'brouillon'} />
    </div>
  );
}
