import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Plus, Upload } from 'lucide-react';
import { get, post, downloadFile, uploadFile } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { EMPLOYE_STATUT, TYPE_CONTRAT_LABEL, SEXE_LABEL } from './statusMaps.js';

const EMPTY_FORM = {
  nom: '', prenom: '', sexe: 'm', date_naissance: '',
  poste: '', entite_id: '', poste_referentiel_id: '',
  type_contrat: 'cdi', salaire_base: '0', telephone: '', email: '', responsable_id: '',
  date_embauche: '',
};

export default function Employes() {
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [entites, setEntites] = useState([]);
  const [postesReferentiel, setPostesReferentiel] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [statutFilter, setStatutFilter] = useState('');
  const [entiteFilter, setEntiteFilter] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [importFile, setImportFile] = useState(null);
  const [importEnCours, setImportEnCours] = useState(false);

  const canCreate = can('rh', 'create');

  const load = () => {
    const params = new URLSearchParams();
    if (statutFilter) params.set('statut', statutFilter);
    if (entiteFilter) params.set('entite_id', entiteFilter);
    const qs = params.toString();
    get(`/rh/employes${qs ? `?${qs}` : ''}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [statutFilter, entiteFilter]);
  useEffect(() => { get('/rh/entites').then(setEntites).catch(() => {}); }, []);
  useEffect(() => { get('/rh/postes-referentiel').then(setPostesReferentiel).catch(() => {}); }, []);

  const submit = async () => {
    try {
      await post('/rh/employes', {
        ...form,
        salaire_base: Number(form.salaire_base),
        responsable_id: form.responsable_id || null,
        poste_referentiel_id: form.poste_referentiel_id || null,
      });
      setForm(EMPTY_FORM);
      setOpen(false);
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const exporter = async () => {
    try {
      await downloadFile('/rh/employes/export', 'dossier-personnel.xlsx');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const controlerImport = async () => {
    if (!importFile) return;
    setImportEnCours(true);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('fichier', importFile);
      const res = await uploadFile('/rh/employes/import?mode=controle', fd);
      setImportResult({ ...res, mode: 'controle' });
    } catch (e) {
      setImportResult({ erreurs: e.data?.erreurs || [], mode: 'controle', failed: true, message: e.message });
    } finally {
      setImportEnCours(false);
    }
  };

  const validerImport = async () => {
    if (!importFile) return;
    setImportEnCours(true);
    try {
      const fd = new FormData();
      fd.append('fichier', importFile);
      const res = await uploadFile('/rh/employes/import?mode=valider', fd);
      toast.success(`${res.importes} employé(s) importé(s)`);
      setImportOpen(false);
      setImportFile(null);
      setImportResult(null);
      load();
    } catch (e) {
      setImportResult({ erreurs: e.data?.erreurs || [], mode: 'valider', failed: true, message: e.message });
    } finally {
      setImportEnCours(false);
    }
  };

  const columns = [
    { key: 'matricule', label: 'Matricule' },
    { key: 'nom', label: 'Nom', render: (e) => `${e.nom} ${e.prenom}` },
    { key: 'poste', label: 'Poste' },
    { key: 'entite_nom', label: 'Entité', render: (e) => e.entite_nom || '—' },
    { key: 'responsable', label: 'Responsable', render: (e) => (e.responsable_nom ? `${e.responsable_nom} ${e.responsable_prenom}` : '—') },
    { key: 'type_contrat', label: 'Contrat', render: (e) => TYPE_CONTRAT_LABEL[e.type_contrat] || e.type_contrat },
    { key: 'statut', label: 'Statut', render: (e) => <StatusBadge status={e.statut} map={EMPLOYE_STATUT} /> },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select className="input max-w-xs" value={statutFilter} onChange={(e) => setStatutFilter(e.target.value)}>
            <option value="">Tous les statuts</option>
            {Object.entries(EMPLOYE_STATUT).map(([code, s]) => (
              <option key={code} value={code}>{s.label}</option>
            ))}
          </select>
          <select className="input max-w-xs" value={entiteFilter} onChange={(e) => setEntiteFilter(e.target.value)}>
            <option value="">Toutes les entités</option>
            {entites.map((e) => <option key={e.id} value={e.id}>{e.nom}</option>)}
          </select>
          <p className="text-sm text-slate-500">{rows.length} employé(s)</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={exporter}><Download size={16} /> Exporter</button>
          {canCreate && (
            <button className="btn-ghost" onClick={() => { setImportResult(null); setImportFile(null); setImportOpen(true); }}>
              <Upload size={16} /> Importer
            </button>
          )}
          {canCreate && (
            <button className="btn-primary" onClick={() => setOpen(true)}>
              <Plus size={18} /> Nouvel employé
            </button>
          )}
        </div>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} onRowClick={(r) => navigate(r.id)} emptyLabel="Aucun employé enregistré." />

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouvel employé" widthClass="max-w-2xl">
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">État civil</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Nom</label>
                <input className="input" value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} />
              </div>
              <div>
                <label className="label">Prénom</label>
                <input className="input" value={form.prenom} onChange={(e) => setForm({ ...form, prenom: e.target.value })} />
              </div>
              <div>
                <label className="label">Sexe</label>
                <select className="input" value={form.sexe} onChange={(e) => setForm({ ...form, sexe: e.target.value })}>
                  {Object.entries(SEXE_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Date de naissance</label>
                <input className="input" type="date" value={form.date_naissance} onChange={(e) => setForm({ ...form, date_naissance: e.target.value })} />
              </div>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Contact</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Téléphone</label>
                <input className="input" value={form.telephone} onChange={(e) => setForm({ ...form, telephone: e.target.value })} />
              </div>
              <div>
                <label className="label">E-mail</label>
                <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Affectation</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Entité</label>
                <select className="input" value={form.entite_id} onChange={(e) => setForm({ ...form, entite_id: e.target.value })}>
                  <option value="">Sélectionner…</option>
                  {entites.map((e) => <option key={e.id} value={e.id}>{e.nom}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Type de contrat</label>
                <select className="input" value={form.type_contrat} onChange={(e) => setForm({ ...form, type_contrat: e.target.value })}>
                  {Object.entries(TYPE_CONTRAT_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Poste référentiel (optionnel)</label>
                <select className="input" value={form.poste_referentiel_id} onChange={(e) => setForm({ ...form, poste_referentiel_id: e.target.value })}>
                  <option value="">— Aucun —</option>
                  {postesReferentiel.map((p) => <option key={p.id} value={p.id}>{p.intitule}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Poste (texte, si non référencé)</label>
                <input className="input" value={form.poste} onChange={(e) => setForm({ ...form, poste: e.target.value })} disabled={!!form.poste_referentiel_id} />
              </div>
              <div>
                <label className="label">Date d'embauche</label>
                <input className="input" type="date" value={form.date_embauche} onChange={(e) => setForm({ ...form, date_embauche: e.target.value })} />
              </div>
              <div>
                <label className="label">Salaire de base</label>
                <input className="input" type="number" min="0" step="0.01" value={form.salaire_base} onChange={(e) => setForm({ ...form, salaire_base: e.target.value })} />
              </div>
              <div>
                <label className="label">Responsable (optionnel)</label>
                <select className="input" value={form.responsable_id} onChange={(e) => setForm({ ...form, responsable_id: e.target.value })}>
                  <option value="">— Aucun —</option>
                  {rows.map((emp) => <option key={emp.id} value={emp.id}>{emp.nom} {emp.prenom}</option>)}
                </select>
              </div>
            </div>
          </div>

          <button
            className="btn-primary w-full"
            onClick={submit}
            disabled={!form.nom.trim() || !form.prenom.trim() || !form.date_naissance || !form.entite_id || (!form.poste.trim() && !form.poste_referentiel_id)}
          >
            Enregistrer
          </button>
        </div>
      </SlideOver>

      <SlideOver open={importOpen} onClose={() => setImportOpen(false)} title="Importer des employés">
        <div className="space-y-3">
          <p className="text-sm text-slate-500">
            Colonnes attendues : Nom, Prénom, Sexe (M/F), Date de naissance, Date d'embauche, Type de contrat, Entité (nom exact), Poste, Email (optionnel), Téléphone (optionnel).
          </p>
          <input type="file" accept=".xlsx" onChange={(e) => { setImportFile(e.target.files?.[0] || null); setImportResult(null); }} />

          {importResult && (
            <div className={`rounded-lg p-3 text-sm ${importResult.erreurs?.length ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
              {importResult.erreurs?.length ? (
                <>
                  <p className="mb-1 font-medium">{importResult.erreurs.length} erreur(s) :</p>
                  <ul className="list-inside list-disc">
                    {importResult.erreurs.map((e, i) => <li key={i}>Ligne {e.ligne} : {e.message}</li>)}
                  </ul>
                </>
              ) : (
                <p>{importResult.valides} ligne(s) valide(s) — prêt à valider l'import.</p>
              )}
            </div>
          )}

          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={controlerImport} disabled={!importFile || importEnCours}>
              {importEnCours ? 'Contrôle…' : 'Contrôler'}
            </button>
            <button
              className="btn-primary flex-1"
              onClick={validerImport}
              disabled={!importFile || importEnCours || !importResult || importResult.erreurs?.length > 0}
            >
              Valider l'import
            </button>
          </div>
        </div>
      </SlideOver>
    </div>
  );
}
