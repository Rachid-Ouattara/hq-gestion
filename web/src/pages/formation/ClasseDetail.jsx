import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { get, post, patch, del } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import AttachmentsPanel from '../../components/AttachmentsPanel.jsx';
import { DOMAINE_LABEL, JOUR_SEMAINE_LABEL } from './statusMaps.js';

const EMPTY_FORM = { titre: '', description: '', ordre: '' };
const EMPTY_EDT_FORM = { domaine: 'informatique', jour_semaine: '1', heure_debut: '', heure_fin: '', salle_id: '', formateur_id: '' };

export default function ClasseDetail() {
  const { ecoleId, classeId } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const [classe, setClasse] = useState(null);
  const [domaine, setDomaine] = useState('ia');
  const [chapitres, setChapitres] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');

  const [emplois, setEmplois] = useState(null);
  const [salles, setSalles] = useState([]);
  const [formateurs, setFormateurs] = useState([]);
  const [edtOpen, setEdtOpen] = useState(false);
  const [edtForm, setEdtForm] = useState(EMPTY_EDT_FORM);

  const canCreate = can('formation', 'create');
  const canUpdate = can('formation', 'update');
  const canDelete = can('formation', 'delete');

  const load = useCallback(() => {
    get(`/formation/ecoles/${ecoleId}/classes/${classeId}`).then(setClasse).catch((e) => setError(e.message));
  }, [ecoleId, classeId]);

  useEffect(() => { load(); }, [load]);

  const loadChapitres = useCallback(() => {
    get(`/formation/chapitres?classe_id=${classeId}&domaine=${domaine}`).then(setChapitres).catch((e) => toast.error(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classeId, domaine]);

  useEffect(() => { loadChapitres(); }, [loadChapitres]);

  const loadEmplois = useCallback(() => {
    get(`/formation/emplois-du-temps?classe_id=${classeId}`).then(setEmplois).catch((e) => toast.error(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classeId]);

  useEffect(() => { loadEmplois(); }, [loadEmplois]);

  useEffect(() => {
    get(`/formation/ecoles/${ecoleId}`).then((e) => setSalles(e.salles || [])).catch(() => {});
    get('/formation/formateurs').then(setFormateurs).catch(() => {});
  }, [ecoleId]);

  const openEdt = () => {
    setEdtForm(EMPTY_EDT_FORM);
    setEdtOpen(true);
  };

  const submitEdt = async () => {
    try {
      await post('/formation/emplois-du-temps', { ...edtForm, classe_id: classeId, jour_semaine: Number(edtForm.jour_semaine) });
      setEdtOpen(false);
      toast.success('Enregistré');
      loadEmplois();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const toggleEdtActif = async (e) => {
    try {
      await patch(`/formation/emplois-du-temps/${e.id}/statut`, { actif: !e.actif });
      toast.success('Mis à jour');
      loadEmplois();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const supprimerEdt = async (e) => {
    if (!window.confirm('Supprimer ce créneau ?')) return;
    try {
      await del(`/formation/emplois-du-temps/${e.id}`);
      toast.success('Supprimé');
      loadEmplois();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const submit = async () => {
    try {
      await post('/formation/chapitres', {
        classe_id: classeId,
        domaine,
        titre: form.titre,
        description: form.description,
        ordre: form.ordre === '' ? undefined : Number(form.ordre),
      });
      setForm(EMPTY_FORM);
      setOpen(false);
      toast.success('Enregistré');
      loadChapitres();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!classe) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  // Un chapitre est "en avance" (hors canevas) si un chapitre d'ordre supérieur est couvert
  // alors que lui ne l'est pas encore — indice que le formateur ne suit pas l'ordre du canevas.
  const maxOrdreCouvert = chapitres ? Math.max(0, ...chapitres.filter((c) => c.couvert).map((c) => c.ordre)) : 0;

  return (
    <div>
      <button onClick={() => navigate(`/modules/formation/ecoles/${ecoleId}`)} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue">
        <ArrowLeft size={16} /> Retour à {classe.ecole_nom}
      </button>

      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-hq-blue">{classe.nom}</h1>
        <p className="text-sm text-slate-500">{classe.ecole_nom}</p>
      </header>

      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      <section className="card mb-6 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Emploi du temps hebdomadaire</h2>
          {canCreate && (
            <button className="btn-ghost !py-1.5 text-xs" onClick={openEdt}>
              <Plus size={14} /> Nouveau créneau
            </button>
          )}
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-slate-400">
            <tr>
              <th className="py-2">Jour</th>
              <th className="py-2">Horaire</th>
              <th className="py-2">Domaine</th>
              <th className="py-2">Salle</th>
              <th className="py-2">Formateur</th>
              <th className="py-2">Statut</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(emplois || []).map((e) => (
              <tr key={e.id}>
                <td className="py-2 text-slate-700">{JOUR_SEMAINE_LABEL[e.jour_semaine]}</td>
                <td className="py-2 text-slate-500">{e.heure_debut.slice(0, 5)} - {e.heure_fin.slice(0, 5)}</td>
                <td className="py-2 text-slate-500">{DOMAINE_LABEL[e.domaine]}</td>
                <td className="py-2 text-slate-500">{e.salle_nom}</td>
                <td className="py-2 text-slate-500">{e.formateur_nom} {e.formateur_prenom}</td>
                <td className="py-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${e.actif ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                    {e.actif ? 'Actif' : 'Inactif'}
                  </span>
                </td>
                <td className="py-2 text-right">
                  <div className="flex items-center justify-end gap-3">
                    {canUpdate && (
                      <button className="text-xs text-hq-blue hover:underline" onClick={() => toggleEdtActif(e)}>
                        {e.actif ? 'Désactiver' : 'Activer'}
                      </button>
                    )}
                    {canDelete && (
                      <button className="text-xs text-red-600 hover:underline" onClick={() => supprimerEdt(e)}>Supprimer</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {emplois && emplois.length === 0 && <p className="py-6 text-center text-sm text-slate-400">Aucun créneau défini.</p>}
        <p className="mt-3 text-xs text-slate-400">
          Le planning des séances (formateurs) se génère automatiquement à partir de ces créneaux, depuis la page Séances.
        </p>
      </section>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border border-slate-300 p-0.5">
          {Object.entries(DOMAINE_LABEL).map(([code, label]) => (
            <button
              key={code}
              onClick={() => setDomaine(code)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                domaine === code ? 'bg-hq-blue text-white' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {canCreate && (
          <button className="btn-ghost !py-1.5 text-xs" onClick={() => setOpen(true)}>
            <Plus size={14} /> Nouveau chapitre
          </button>
        )}
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">
          Canevas — {DOMAINE_LABEL[domaine]}
        </h2>
        {!chapitres ? (
          <p className="text-sm text-slate-400">Chargement…</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {chapitres.map((c) => {
              const enAvanceSurCelui = !c.couvert && c.ordre < maxOrdreCouvert;
              const isExpanded = expandedId === c.id;
              return (
                <div key={c.id}>
                  <button
                    className="flex w-full items-center justify-between gap-3 py-3 text-left"
                    onClick={() => setExpandedId(isExpanded ? null : c.id)}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-700">{c.ordre}. {c.titre}</span>
                      {enAvanceSurCelui && (
                        <span className="flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
                          <AlertTriangle size={12} /> Sauté ?
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {c.couvert ? (
                        <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                          <CheckCircle2 size={12} /> Couvert le {new Date(c.derniere_couverture).toLocaleDateString('fr-FR')}
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">Non couvert</span>
                      )}
                      {isExpanded ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="pb-4 pl-1">
                      {c.description && <p className="mb-3 text-sm text-slate-600">{c.description}</p>}
                      <AttachmentsPanel moduleCode="formation" entityType="chapitre" entityId={c.id} />
                    </div>
                  )}
                </div>
              );
            })}
            {chapitres.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-400">Aucun chapitre défini pour ce domaine.</p>
            )}
          </div>
        )}
      </section>

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouveau chapitre">
        <div className="space-y-3">
          <p className="text-sm text-slate-500">Domaine : {DOMAINE_LABEL[domaine]}</p>
          <div>
            <label className="label">Titre</label>
            <input className="input" value={form.titre} onChange={(e) => setForm({ ...form, titre: e.target.value })} placeholder="Ex. Introduction aux réseaux de neurones" />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea className="input" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div>
            <label className="label">Ordre</label>
            <input className="input" type="number" min="0" value={form.ordre} onChange={(e) => setForm({ ...form, ordre: e.target.value })} />
          </div>
          <button className="btn-primary w-full" onClick={submit} disabled={!form.titre.trim()}>Enregistrer</button>
        </div>
      </SlideOver>

      <SlideOver open={edtOpen} onClose={() => setEdtOpen(false)} title="Nouveau créneau">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Jour</label>
              <select className="input" value={edtForm.jour_semaine} onChange={(e) => setEdtForm({ ...edtForm, jour_semaine: e.target.value })}>
                {Object.entries(JOUR_SEMAINE_LABEL).map(([code, label]) => (
                  <option key={code} value={code}>{label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Domaine</label>
              <select className="input" value={edtForm.domaine} onChange={(e) => setEdtForm({ ...edtForm, domaine: e.target.value })}>
                {Object.entries(DOMAINE_LABEL).map(([code, label]) => (
                  <option key={code} value={code}>{label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Début</label>
              <input className="input" type="time" value={edtForm.heure_debut} onChange={(e) => setEdtForm({ ...edtForm, heure_debut: e.target.value })} />
            </div>
            <div>
              <label className="label">Fin</label>
              <input className="input" type="time" value={edtForm.heure_fin} onChange={(e) => setEdtForm({ ...edtForm, heure_fin: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Salle</label>
            <select className="input" value={edtForm.salle_id} onChange={(e) => setEdtForm({ ...edtForm, salle_id: e.target.value })}>
              <option value="">Sélectionner…</option>
              {salles.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Formateur</label>
            <select className="input" value={edtForm.formateur_id} onChange={(e) => setEdtForm({ ...edtForm, formateur_id: e.target.value })}>
              <option value="">Sélectionner…</option>
              {formateurs.map((f) => <option key={f.id} value={f.id}>{f.nom} {f.prenom}</option>)}
            </select>
          </div>
          <p className="text-xs text-slate-400">
            Le formateur doit être déclaré qualifié dans le domaine choisi (voir « Spécialités des formateurs » dans Séances).
          </p>
          <button
            className="btn-primary w-full"
            onClick={submitEdt}
            disabled={!edtForm.heure_debut || !edtForm.heure_fin || !edtForm.salle_id || !edtForm.formateur_id}
          >
            Enregistrer
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
