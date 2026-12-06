import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Search } from 'lucide-react';
import { get, downloadFile } from '../../lib/api.js';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { CANDIDAT_STATUT } from './statusMaps.js';

export default function Candidats() {
  const toast = useToast();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [statutFilter, setStatutFilter] = useState('');
  const [cvFilter, setCvFilter] = useState('');

  const load = () => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (statutFilter) params.set('statut', statutFilter);
    if (cvFilter) params.set('has_cv', cvFilter);
    const qs = params.toString();
    get(`/rh/candidats${qs ? `?${qs}` : ''}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  };

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, statutFilter, cvFilter]);

  const telechargerCv = async (e, row) => {
    e.stopPropagation();
    try {
      await downloadFile(`/attachments/${row.cv_id}/download`, row.cv_nom_original);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const columns = [
    { key: 'candidat', label: 'Candidat', render: (c) => `${c.nom} ${c.prenom}` },
    { key: 'contact', label: 'Contact', render: (c) => c.email || c.telephone || '—' },
    { key: 'poste_titre', label: 'Poste' },
    { key: 'source', label: 'Source', render: (c) => c.source || '—' },
    { key: 'statut', label: 'Statut', render: (c) => <StatusBadge status={c.statut} map={CANDIDAT_STATUT} /> },
    {
      key: 'cv',
      label: 'CV',
      render: (c) => c.cv_id ? (
        <button className="flex items-center gap-1 text-xs text-hq-blue hover:underline" onClick={(e) => telechargerCv(e, c)}>
          <FileText size={13} /> Télécharger
        </button>
      ) : (
        <span className="text-xs text-slate-400">—</span>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative max-w-xs flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher un nom, prénom, e-mail…"
          />
        </div>
        <select className="input max-w-xs" value={statutFilter} onChange={(e) => setStatutFilter(e.target.value)}>
          <option value="">Tous les statuts</option>
          {Object.entries(CANDIDAT_STATUT).map(([code, s]) => (
            <option key={code} value={code}>{s.label}</option>
          ))}
        </select>
        <select className="input max-w-xs" value={cvFilter} onChange={(e) => setCvFilter(e.target.value)}>
          <option value="">CV — indifférent</option>
          <option value="true">Avec CV</option>
          <option value="false">Sans CV</option>
        </select>
        <p className="text-sm text-slate-500">{rows.length} candidat(s)</p>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} onRowClick={(c) => navigate(`/modules/rh/candidats/${c.id}`)} emptyLabel="Aucun candidat." />
    </div>
  );
}
