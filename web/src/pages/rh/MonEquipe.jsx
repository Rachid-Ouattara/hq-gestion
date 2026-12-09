import { useEffect, useState } from 'react';
import { get } from '../../lib/api.js';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { EMPLOYE_STATUT } from './statusMaps.js';

export default function MonEquipe() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    get('/rh/employes/mon-equipe').then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const columns = [
    { key: 'nom', label: 'Nom', render: (e) => `${e.nom} ${e.prenom}` },
    { key: 'matricule', label: 'Matricule' },
    { key: 'poste', label: 'Poste', render: (e) => e.poste || '—' },
    { key: 'entite_nom', label: 'Entité', render: (e) => e.entite_nom || '—' },
    { key: 'email', label: 'E-mail', render: (e) => e.email || '—' },
    { key: 'telephone', label: 'Téléphone', render: (e) => e.telephone || '—' },
    { key: 'statut', label: 'Statut', render: (e) => <StatusBadge status={e.statut} map={EMPLOYE_STATUT} /> },
  ];

  return (
    <div>
      <p className="mb-4 text-sm text-slate-500">
        {rows.length} membre(s) d'équipe (subordonnés directs et indirects). Vue résumée, sans données salariales ni familiales.
      </p>
      <DataTable columns={columns} rows={rows} loading={loading} emptyLabel="Aucun subordonné." />
    </div>
  );
}
