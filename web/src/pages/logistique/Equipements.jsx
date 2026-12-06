import { useEffect, useState } from 'react';
import { get, patch } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { EQUIPEMENT_ETAT, EQUIPEMENT_TYPE_LABEL } from '../formation/statusMaps.js';

export default function Equipements() {
  const { can } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pays, setPays] = useState([]);
  const [paysFilter, setPaysFilter] = useState('');
  const [etatFilter, setEtatFilter] = useState('');
  const [selected, setSelected] = useState(null);

  const canUpdate = can('logistique', 'update');

  const load = () => {
    const params = new URLSearchParams();
    if (paysFilter) params.set('pays', paysFilter);
    if (etatFilter) params.set('etat', etatFilter);
    const qs = params.toString();
    get(`/logistique/equipements${qs ? `?${qs}` : ''}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [paysFilter, etatFilter]);
  useEffect(() => { get('/logistique/pays').then(setPays).catch(() => {}); }, []);

  const openDetail = async (row) => {
    try {
      const detail = await get(`/logistique/equipements/${row.id}`);
      setSelected(detail);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const changerEtat = async (etat) => {
    try {
      await patch(`/logistique/equipements/${selected.id}/etat`, { etat });
      toast.success('Mis à jour');
      const detail = await get(`/logistique/equipements/${selected.id}`);
      setSelected(detail);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const columns = [
    { key: 'designation', label: 'Équipement' },
    { key: 'type_equipement', label: 'Type', render: (r) => EQUIPEMENT_TYPE_LABEL[r.type_equipement] || r.type_equipement },
    { key: 'pays', label: 'Pays' },
    { key: 'ecole_nom', label: 'École', render: (r) => `${r.ecole_nom} (${r.salle_nom})` },
    { key: 'etat', label: 'État', render: (r) => <StatusBadge status={r.etat} map={EQUIPEMENT_ETAT} /> },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select className="input max-w-xs" value={paysFilter} onChange={(e) => setPaysFilter(e.target.value)}>
          <option value="">Tous les pays</option>
          {pays.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select className="input max-w-xs" value={etatFilter} onChange={(e) => setEtatFilter(e.target.value)}>
          <option value="">Tous les états</option>
          {Object.entries(EQUIPEMENT_ETAT).map(([code, s]) => (
            <option key={code} value={code}>{s.label}</option>
          ))}
        </select>
        <p className="text-sm text-slate-500">{rows.length} équipement(s)</p>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} onRowClick={openDetail} emptyLabel="Aucun équipement déployé." />

      <SlideOver open={!!selected} onClose={() => setSelected(null)} title={selected?.designation || 'Équipement'}>
        {selected && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-slate-400">Type</dt><dd className="text-slate-700">{EQUIPEMENT_TYPE_LABEL[selected.type_equipement] || selected.type_equipement}</dd></div>
              <div><dt className="text-slate-400">N° de série</dt><dd className="text-slate-700">{selected.numero_serie || '—'}</dd></div>
              <div><dt className="text-slate-400">École</dt><dd className="text-slate-700">{selected.ecole_nom}</dd></div>
              <div><dt className="text-slate-400">Salle</dt><dd className="text-slate-700">{selected.salle_nom}</dd></div>
              <div><dt className="text-slate-400">Pays</dt><dd className="text-slate-700">{selected.pays}</dd></div>
              <div><dt className="text-slate-400">Ville</dt><dd className="text-slate-700">{selected.ville}</dd></div>
            </dl>

            <div>
              <label className="label">État</label>
              {canUpdate ? (
                <select className="input" value={selected.etat} onChange={(e) => changerEtat(e.target.value)}>
                  {Object.entries(EQUIPEMENT_ETAT).map(([code, s]) => (
                    <option key={code} value={code}>{s.label}</option>
                  ))}
                </select>
              ) : (
                <StatusBadge status={selected.etat} map={EQUIPEMENT_ETAT} />
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Historique de maintenance</h3>
              {selected.historique_maintenance.length === 0 ? (
                <p className="text-sm text-slate-400">Aucune intervention enregistrée.</p>
              ) : (
                <div className="space-y-3">
                  {selected.historique_maintenance.map((h) => (
                    <div key={h.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="font-medium text-slate-700">{new Date(h.date_visite).toLocaleDateString('fr-FR')}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${h.constat_statut === 'resolu' ? 'bg-emerald-50 text-emerald-700' : 'bg-hq-orange/15 text-hq-orange-dark'}`}>
                          {h.constat_statut === 'resolu' ? 'Résolu' : h.constat_statut === 'en_cours' ? 'En cours' : 'Signalé'}
                        </span>
                      </div>
                      <p className="text-slate-600">{h.panne_constatee}</p>
                      {h.solution && <p className="mt-1 text-slate-500">Solution : {h.solution}</p>}
                      {h.technicien_nom && <p className="mt-1 text-xs text-slate-400">Par {h.technicien_nom} {h.technicien_prenom}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </SlideOver>
    </div>
  );
}
