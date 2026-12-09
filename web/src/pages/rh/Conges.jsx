import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Pencil, Plus, Users, Wallet } from 'lucide-react';
import { get, post, downloadFile } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { CONGE_STATUT } from './statusMaps.js';

const EMPTY_FORM = { employe_id: '', type_absence_code: 'conge_annuel', date_debut: '', date_fin: '', demi_journee: '', motif: '' };
const EMPTY_AJUSTEMENT = { ajustement: '', motif: '' };

const segmentClass = (isActive) =>
  `whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-hq-blue text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
  }`;

export default function Conges() {
  const { can, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [segment, setSegment] = useState('demandes');

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [employes, setEmployes] = useState([]);
  const [typesAbsence, setTypesAbsence] = useState([]);
  const [statutFilter, setStatutFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [jours, setJours] = useState(null);
  const [joursLoading, setJoursLoading] = useState(false);
  const [solde, setSolde] = useState(null);
  const [aUneEquipe, setAUneEquipe] = useState(false);
  const [equipeRows, setEquipeRows] = useState([]);
  const [equipeLoading, setEquipeLoading] = useState(false);
  const [soldesRows, setSoldesRows] = useState([]);
  const [soldesLoading, setSoldesLoading] = useState(false);
  const [ajusterEmploye, setAjusterEmploye] = useState(null);
  const [ajusterForm, setAjusterForm] = useState(EMPTY_AJUSTEMENT);

  const canCreate = can('rh', 'create');
  const canGererSoldes = can('rh', 'update');
  const isStaff = !['formateur', 'employe'].includes(user?.role);
  const typeChoisi = typesAbsence.find((t) => t.code === form.type_absence_code);

  const load = () => {
    const qs = statutFilter ? `?statut=${statutFilter}` : '';
    get(`/rh/conges${qs}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [statutFilter]);
  useEffect(() => { if (isStaff) get('/rh/employes?statut=actif').then(setEmployes).catch(() => {}); }, [isStaff]);
  useEffect(() => { get('/rh/conges/types-absence').then(setTypesAbsence).catch(() => {}); }, []);
  useEffect(() => { get('/rh/employes/mon-equipe').then((r) => setAUneEquipe(r.length > 0)).catch(() => {}); }, []);

  useEffect(() => {
    if (segment !== 'equipe') return;
    setEquipeLoading(true);
    get('/rh/conges/equipe-calendrier').then(setEquipeRows).catch((e) => toast.error(e.message)).finally(() => setEquipeLoading(false));
  }, [segment]);

  useEffect(() => {
    if (segment !== 'soldes' || !canGererSoldes) return;
    setSoldesLoading(true);
    get('/rh/conges/soldes').then(setSoldesRows).catch((e) => toast.error(e.message)).finally(() => setSoldesLoading(false));
  }, [segment, canGererSoldes]);

  // US-CNG-03 — calcul des jours ouvrés en direct, debounce sur le
  // changement de dates/demi-journée pour éviter une requête par frappe.
  useEffect(() => {
    if (!open || !form.date_debut || !form.date_fin) { setJours(null); return; }
    const t = setTimeout(() => {
      setJoursLoading(true);
      const params = new URLSearchParams({ date_debut: form.date_debut, date_fin: form.date_fin });
      if (form.demi_journee) params.set('demi_journee', form.demi_journee);
      get(`/rh/conges/calcul-jours?${params}`).then((r) => setJours(r.jours)).catch(() => setJours(null)).finally(() => setJoursLoading(false));
    }, 400);
    return () => clearTimeout(t);
  }, [open, form.date_debut, form.date_fin, form.demi_journee]);

  // US-CNG-01 — affiche le solde restant de l'employé sélectionné (soi-même
  // en self-service) pour l'année de la demande, si le type en consomme.
  useEffect(() => {
    if (!open || !typeChoisi?.decompte_solde) { setSolde(null); return; }
    if (isStaff && !form.employe_id) { setSolde(null); return; }
    const annee = form.date_debut ? new Date(form.date_debut).getFullYear() : new Date().getFullYear();
    const params = new URLSearchParams({ annee: String(annee) });
    if (isStaff) params.set('employe_id', form.employe_id);
    get(`/rh/conges/soldes?${params}`).then(setSolde).catch(() => setSolde(null));
  }, [open, isStaff, form.employe_id, form.date_debut, typeChoisi]);

  const openCreate = () => { setForm(EMPTY_FORM); setJours(null); setSolde(null); setOpen(true); };

  const submit = async () => {
    try {
      await post('/rh/conges', { ...form, demi_journee: form.demi_journee || null });
      setOpen(false);
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const exporterSoldes = async () => {
    try {
      await downloadFile('/rh/conges/soldes/export', `soldes-conges-${new Date().getFullYear()}.xlsx`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const soumettreAjustement = async () => {
    try {
      await post(`/rh/conges/soldes/${ajusterEmploye.id}/ajuster`, {
        ajustement: Number(ajusterForm.ajustement),
        motif: ajusterForm.motif,
      });
      toast.success('Solde ajusté');
      setAjusterEmploye(null);
      setAjusterForm(EMPTY_AJUSTEMENT);
      get('/rh/conges/soldes').then(setSoldesRows).catch(() => {});
    } catch (e) {
      toast.error(e.message);
    }
  };

  const columns = [
    { key: 'numero', label: 'N°' },
    ...(isStaff ? [{ key: 'employe_nom', label: 'Employé', render: (c) => `${c.employe_nom} ${c.employe_prenom}` }] : []),
    { key: 'type_libelle', label: 'Type', render: (c) => c.type_libelle || c.type_absence_code },
    { key: 'date_debut', label: 'Période', render: (c) => `${new Date(c.date_debut).toLocaleDateString('fr-FR')} → ${new Date(c.date_fin).toLocaleDateString('fr-FR')}` },
    { key: 'nombre_jours', label: 'Jours' },
    { key: 'statut', label: 'Statut', render: (c) => <StatusBadge status={c.statut} map={CONGE_STATUT} /> },
  ];

  const equipeColumns = [
    { key: 'nom', label: 'Employé', render: (c) => `${c.nom} ${c.prenom}` },
    { key: 'type_libelle', label: 'Type' },
    { key: 'date_debut', label: 'Période', render: (c) => `${new Date(c.date_debut).toLocaleDateString('fr-FR')} → ${new Date(c.date_fin).toLocaleDateString('fr-FR')}` },
    { key: 'nombre_jours', label: 'Jours' },
  ];

  const soldesColumns = [
    { key: 'matricule', label: 'Matricule' },
    { key: 'nom', label: 'Nom', render: (s) => `${s.nom} ${s.prenom}` },
    { key: 'acquis', label: 'Acquis' },
    { key: 'report_annee_precedente', label: 'Report N-1' },
    { key: 'ajustement', label: 'Ajustement' },
    { key: 'pris', label: 'Pris' },
    { key: 'en_attente', label: 'En attente' },
    { key: 'restant', label: 'Restant' },
    {
      key: 'actions',
      label: '',
      render: (s) => (
        <button
          className="btn-ghost !py-1 text-xs"
          onClick={(e) => { e.stopPropagation(); setAjusterEmploye(s); setAjusterForm(EMPTY_AJUSTEMENT); }}
        >
          <Pencil size={13} /> Ajuster
        </button>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button type="button" className={segmentClass(segment === 'demandes')} onClick={() => setSegment('demandes')}>
            Demandes
          </button>
          {aUneEquipe && (
            <button type="button" className={segmentClass(segment === 'equipe')} onClick={() => setSegment('equipe')}>
              <Users size={14} className="mr-1 inline" /> Calendrier d'équipe
            </button>
          )}
          {canGererSoldes && (
            <button type="button" className={segmentClass(segment === 'soldes')} onClick={() => setSegment('soldes')}>
              <Wallet size={14} className="mr-1 inline" /> Soldes de congés
            </button>
          )}
        </div>
        {segment === 'demandes' && canCreate && (
          <button className="btn-primary" onClick={openCreate}>
            <Plus size={18} /> Nouvelle demande
          </button>
        )}
        {segment === 'soldes' && (
          <button className="btn-ghost" onClick={exporterSoldes}>
            <Download size={16} /> Exporter
          </button>
        )}
      </div>

      {segment === 'demandes' && (
        <>
          <div className="mb-4">
            <select className="input max-w-xs" value={statutFilter} onChange={(e) => setStatutFilter(e.target.value)}>
              <option value="">Tous les statuts</option>
              {Object.entries(CONGE_STATUT).map(([code, s]) => (
                <option key={code} value={code}>{s.label}</option>
              ))}
            </select>
          </div>
          <DataTable columns={columns} rows={rows} loading={loading} onRowClick={(r) => navigate(`${r.id}`)} emptyLabel="Aucune demande de congé." />
        </>
      )}

      {segment === 'equipe' && (
        <DataTable columns={equipeColumns} rows={equipeRows} loading={equipeLoading} onRowClick={(r) => navigate(`${r.id}`)} emptyLabel="Aucun congé validé à venir dans votre équipe." />
      )}

      {segment === 'soldes' && canGererSoldes && (
        <DataTable columns={soldesColumns} rows={soldesRows} loading={soldesLoading} emptyLabel="Aucun employé actif." />
      )}

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouvelle demande de congé">
        <div className="space-y-3">
          {isStaff && (
            <div>
              <label className="label">Employé</label>
              <select className="input" value={form.employe_id} onChange={(e) => setForm({ ...form, employe_id: e.target.value })}>
                <option value="">Sélectionner…</option>
                {employes.map((e) => (
                  <option key={e.id} value={e.id}>{e.nom} {e.prenom} — {e.matricule}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="label">Type d'absence</label>
            <select className="input" value={form.type_absence_code} onChange={(e) => setForm({ ...form, type_absence_code: e.target.value })}>
              {typesAbsence.map((t) => (
                <option key={t.code} value={t.code}>{t.libelle}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Date de début</label>
              <input
                className="input" type="date" value={form.date_debut}
                onChange={(e) => setForm({ ...form, date_debut: e.target.value, date_fin: form.demi_journee ? e.target.value : form.date_fin })}
              />
            </div>
            <div>
              <label className="label">Date de fin</label>
              <input
                className="input" type="date" value={form.date_fin} disabled={!!form.demi_journee}
                onChange={(e) => setForm({ ...form, date_fin: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="label">Durée</label>
            <select
              className="input" value={form.demi_journee}
              onChange={(e) => setForm({ ...form, demi_journee: e.target.value, date_fin: e.target.value ? form.date_debut : form.date_fin })}
            >
              <option value="">Journée(s) complète(s)</option>
              <option value="matin">Demi-journée — matin</option>
              <option value="apres_midi">Demi-journée — après-midi</option>
            </select>
          </div>

          {(joursLoading || jours !== null) && (
            <p className="rounded-lg bg-hq-blue-light px-3 py-2 text-sm text-hq-blue">
              {joursLoading ? 'Calcul des jours ouvrés…' : `${jours} jour(s) ouvré(s)`}
            </p>
          )}
          {solde && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
              Solde restant : <span className="font-semibold text-slate-800">{solde.restant}</span> jour(s)
              {solde.en_attente > 0 && <span className="text-slate-400"> ({solde.en_attente} en attente)</span>}
            </p>
          )}

          <div>
            <label className="label">Motif</label>
            <textarea className="input" rows={2} value={form.motif} onChange={(e) => setForm({ ...form, motif: e.target.value })} />
          </div>
          <button
            className="btn-primary w-full"
            onClick={submit}
            disabled={(isStaff && !form.employe_id) || !form.date_debut || !form.date_fin}
          >
            Enregistrer en brouillon
          </button>
        </div>
      </SlideOver>

      <SlideOver open={!!ajusterEmploye} onClose={() => setAjusterEmploye(null)} title={`Ajuster le solde — ${ajusterEmploye?.nom || ''} ${ajusterEmploye?.prenom || ''}`}>
        <div className="space-y-3">
          <div>
            <label className="label">Ajustement (jours, négatif pour retirer)</label>
            <input
              className="input" type="number" step="0.5"
              value={ajusterForm.ajustement}
              onChange={(e) => setAjusterForm({ ...ajusterForm, ajustement: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Motif</label>
            <textarea className="input" rows={2} value={ajusterForm.motif} onChange={(e) => setAjusterForm({ ...ajusterForm, motif: e.target.value })} />
          </div>
          <button
            className="btn-primary w-full"
            onClick={soumettreAjustement}
            disabled={!ajusterForm.ajustement || ajusterForm.motif.trim().length < 3}
          >
            Enregistrer l'ajustement
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
