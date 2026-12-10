import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { get } from '../../lib/api.js';
import StatusBadge from '../../components/StatusBadge.jsx';
import StatCard from '../../components/StatCard.jsx';
import { FACTURE_STATUS } from './statusMaps.js';

function fmt(n) {
  return Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2 });
}

export default function ClientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [client, setClient] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    get(`/commercial/clients/${id}`).then(setClient).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  if (!client) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  const solde = Number(client.ca_facture) - Number(client.ca_encaisse);

  return (
    <div>
      <button onClick={() => navigate('/modules/commercial/clients')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue">
        <ArrowLeft size={16} /> Retour aux clients
      </button>

      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-hq-blue">{client.nom}</h1>
        <p className="text-sm text-slate-500">
          {client.contact_nom ? `${client.contact_nom} · ` : ''}
          {client.telephone || '—'} {client.email ? `· ${client.email}` : ''}
        </p>
      </header>

      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="CA facturé" value={fmt(client.ca_facture)} />
        <StatCard label="CA encaissé" value={fmt(client.ca_encaisse)} />
        <StatCard label="Solde impayé" value={fmt(solde)} accent={solde > 0} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Factures</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-slate-400">
            <tr>
              <th className="py-2">N°</th>
              <th className="py-2">Date</th>
              <th className="py-2 text-right">Montant</th>
              <th className="py-2 text-right">Encaissé</th>
              <th className="py-2">Statut</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {client.factures.map((f) => (
              <tr
                key={f.id}
                className="cursor-pointer hover:bg-hq-blue-light/40"
                onClick={() => navigate(`/modules/commercial/factures/${f.id}`)}
              >
                <td className="py-2 text-slate-700">{f.numero}</td>
                <td className="py-2 text-slate-500">{new Date(f.date_facture).toLocaleDateString('fr-FR')}</td>
                <td className="py-2 text-right">{fmt(f.montant_total)}</td>
                <td className="py-2 text-right">{fmt(f.total_encaisse)}</td>
                <td className="py-2"><StatusBadge status={f.statut} map={FACTURE_STATUS} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {client.factures.length === 0 && <p className="py-6 text-center text-sm text-slate-400">Aucune facture pour ce client.</p>}
      </section>
    </div>
  );
}
