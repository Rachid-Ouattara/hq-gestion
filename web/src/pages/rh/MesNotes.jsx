import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';

/** Notes de service reçues par l'utilisateur (espace libre-service). Ouvrir
 * une note enregistre l'accusé de lecture. */
export default function MesNotes() {
  const toast = useToast();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    get('/administrative/notes').then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nonLues = rows.filter((n) => !n.lu_par_moi_le).length;

  const columns = [
    { key: 'numero', label: 'N°' },
    {
      key: 'objet',
      label: 'Objet',
      render: (n) => <span className={n.lu_par_moi_le ? '' : 'font-semibold text-slate-800'}>{n.objet}</span>,
    },
    { key: 'date_note', label: 'Date', render: (n) => new Date(n.date_note).toLocaleDateString('fr-FR') },
    {
      key: 'lu',
      label: 'Lecture',
      render: (n) =>
        n.lu_par_moi_le ? (
          <span className="text-xs text-emerald-700">Lue le {new Date(n.lu_par_moi_le).toLocaleDateString('fr-FR')}</span>
        ) : (
          <span className="rounded-full bg-hq-orange/15 px-2 py-0.5 text-xs font-medium text-hq-orange-dark">À lire</span>
        ),
    },
  ];

  return (
    <div>
      <p className="mb-4 text-sm text-slate-500">
        {rows.length} note(s) reçue(s){nonLues > 0 ? ` · ${nonLues} à lire` : ''}
      </p>
      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        onRowClick={(n) => navigate(`/modules/administrative/notes/${n.id}`)}
        emptyLabel="Aucune note de service reçue."
      />
    </div>
  );
}
