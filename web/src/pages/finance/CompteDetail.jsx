import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Upload } from 'lucide-react';
import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import { get, downloadFile, uploadFile } from '../../lib/api.js';
import { useToast } from '../../lib/toast.jsx';
import StatCard from '../../components/StatCard.jsx';
import DataTable from '../../components/DataTable.jsx';
import LineChart from '../../components/charts/LineChart.jsx';
import { COMPTE_TYPE_LABEL, TYPE_TRESORERIE_LABEL } from './statusMaps.js';

const JOURS_OPTIONS = [30, 60, 90];

function fmt(n) {
  return Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2 });
}

function toISODate(date) {
  return date.toLocaleDateString('sv-SE');
}

export default function CompteDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const fileInputRef = useRef(null);

  const [compte, setCompte] = useState(null);
  const [mouvements, setMouvements] = useState(null);
  const [jours, setJours] = useState(30);
  const [error, setError] = useState('');
  const [importEnCours, setImportEnCours] = useState(false);
  const [importErreurs, setImportErreurs] = useState([]);

  const from = useMemo(() => toISODate(new Date(new Date().setDate(new Date().getDate() - jours))), [jours]);
  const to = useMemo(() => toISODate(new Date()), []);

  const loadCompte = useCallback(() => {
    get(`/finance/comptes/${id}`).then(setCompte).catch((e) => setError(e.message));
  }, [id]);

  const loadMouvements = useCallback(() => {
    get(`/finance/comptes/${id}/mouvements?from=${from}&to=${to}`).then(setMouvements).catch((e) => toast.error(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, from, to]);

  useEffect(() => { loadCompte(); }, [loadCompte]);
  useEffect(() => { loadMouvements(); }, [loadMouvements]);

  const soldeSeries = useMemo(() => {
    if (!compte || !mouvements) return null;
    const netByDay = new Map();
    for (const m of mouvements) {
      const day = m.date_mouvement.slice(0, 10);
      const delta = m.type === 'encaissement' ? Number(m.montant) : -Number(m.montant);
      netByDay.set(day, (netByDay.get(day) || 0) + delta);
    }
    const netPeriodeTotal = [...netByDay.values()].reduce((a, b) => a + b, 0);
    let running = Number(compte.solde) - netPeriodeTotal;

    const days = [...new Set(mouvements.map((m) => m.date_mouvement.slice(0, 10)))].sort();
    const points = days.map((d) => {
      running += netByDay.get(d) || 0;
      return { x: d, y: running };
    });
    return [{ key: 'solde', label: 'Solde', color: '#2a9d8f', points }];
  }, [compte, mouvements]);

  const exporter = async () => {
    try {
      await downloadFile(`/finance/comptes/${id}/mouvements/export?from=${from}&to=${to}`, `mouvements-${compte.code}.xlsx`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const importer = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportEnCours(true);
    setImportErreurs([]);
    try {
      const formData = new FormData();
      formData.append('fichier', file);
      const res = await uploadFile(`/finance/comptes/${id}/mouvements/import`, formData);
      toast.success(`${res.importes} mouvement(s) importé(s)`);
      loadCompte();
      loadMouvements();
    } catch (err) {
      if (err.data?.erreurs?.length) {
        setImportErreurs(err.data.erreurs);
        toast.error('Fichier invalide — voir le détail ci-dessous');
      } else {
        toast.error(err.message);
      }
    } finally {
      setImportEnCours(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  if (!compte) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  const columns = [
    { key: 'date_mouvement', label: 'Date', render: (m) => new Date(m.date_mouvement).toLocaleDateString('fr-FR') },
    {
      key: 'type',
      label: 'Type',
      render: (m) => (
        <span className={m.type === 'encaissement' ? 'text-emerald-700' : 'text-red-600'}>
          {m.type === 'encaissement' ? 'Encaissement' : 'Décaissement'}
        </span>
      ),
    },
    { key: 'libelle', label: 'Libellé' },
    {
      key: 'montant',
      label: 'Montant',
      render: (m) => (
        <span className={m.type === 'encaissement' ? 'text-emerald-700' : 'text-red-600'}>
          {m.type === 'encaissement' ? '+' : '-'} {fmt(m.montant)}
        </span>
      ),
    },
  ];

  return (
    <div>
      <button onClick={() => navigate('/modules/finance/comptabilite')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue">
        <ArrowLeft size={16} /> Retour à la comptabilité générale
      </button>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">{compte.code} — {compte.libelle}</h1>
          <p className="text-sm text-slate-500">
            {COMPTE_TYPE_LABEL[compte.type] || compte.type}
            {compte.type_tresorerie && ` · ${TYPE_TRESORERIE_LABEL[compte.type_tresorerie]}`}
          </p>
        </div>
        <StatCard label="Solde actuel" value={fmt(compte.solde)} accent={Number(compte.solde) < 0} />
      </header>

      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      <section className="card mb-6 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Évolution du solde</h2>
          <div className="flex gap-1 rounded-lg border border-slate-300 p-0.5">
            {JOURS_OPTIONS.map((j) => (
              <button
                key={j}
                onClick={() => setJours(j)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${jours === j ? 'bg-hq-blue text-white' : 'text-slate-500 hover:bg-slate-50'}`}
              >
                {j}j
              </button>
            ))}
          </div>
        </div>
        {soldeSeries ? <LineChart series={soldeSeries} formatValue={(v) => fmt(v)} /> : <p className="text-sm text-slate-400">Chargement…</p>}
      </section>

      <section className="card mb-6 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Mouvements ({jours} derniers jours)</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-ghost" onClick={exporter}>
              <Download size={16} /> Exporter Excel
            </button>
            <button className="btn-ghost" onClick={() => fileInputRef.current?.click()} disabled={importEnCours}>
              <Upload size={16} /> {importEnCours ? 'Import…' : 'Importer Excel'}
            </button>
            <input ref={fileInputRef} type="file" accept=".xlsx" className="hidden" onChange={importer} />
          </div>
        </div>
        <p className="mb-3 text-xs text-slate-400">
          Modèle attendu : colonnes Date, Type (Encaissement/Décaissement), Libellé, Montant, et en option Activité (encaissements) ou Catégorie (décaissements).
          Un export récent peut servir de modèle de départ.
        </p>
        {importErreurs.length > 0 && (
          <div className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            <p className="font-medium">Import refusé — corrigez les lignes suivantes puis réessayez :</p>
            <ul className="mt-1 list-inside list-disc">
              {importErreurs.map((e, i) => (
                <li key={i}>Ligne {e.ligne} : {e.message}</li>
              ))}
            </ul>
          </div>
        )}
        <DataTable columns={columns} rows={mouvements || []} loading={!mouvements} emptyLabel="Aucun mouvement sur cette période." />
      </section>
    </div>
  );
}
