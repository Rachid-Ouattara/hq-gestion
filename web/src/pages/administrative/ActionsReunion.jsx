import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { useToast } from '../../lib/toast.jsx';
import ActionsTable from './ActionsTable.jsx';

/**
 * Suivi transverse des actions de réunion. `mesActions` : seulement celles
 * de l'utilisateur (espace libre-service) ; sinon le personnel voit tout,
 * avec un filtre « les miennes ».
 */
export default function ActionsReunion({ mesActions = false }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtre, setFiltre] = useState('ouvertes');
  const [miennes, setMiennes] = useState(mesActions);

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (filtre === 'en_retard') params.set('en_retard', '1');
    else if (filtre) params.set('statut', filtre);
    if (miennes) params.set('mine', '1');
    get(`/administrative/agenda/actions?${params}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtre, miennes]);
  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select className="input w-auto" value={filtre} onChange={(e) => setFiltre(e.target.value)}>
          <option value="ouvertes">À faire et en cours</option>
          <option value="en_retard">En retard</option>
          <option value="faite">Faites</option>
          <option value="">Toutes</option>
        </select>
        {!mesActions && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={miennes} onChange={(e) => setMiennes(e.target.checked)} /> Seulement les miennes
          </label>
        )}
        <p className="text-sm text-slate-500">{rows.length} action(s)</p>
      </div>
      <div className="card p-5">
        {loading ? (
          <p className="text-sm text-slate-400">Chargement…</p>
        ) : (
          <ActionsTable actions={rows} onChange={load} afficherReunion onOuvrirReunion={(agendaId) => navigate(`/modules/administrative/agenda/${agendaId}`)} />
        )}
      </div>
    </div>
  );
}
