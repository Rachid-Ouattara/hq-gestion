import { useEffect, useState } from 'react';
import { PackageOpen } from 'lucide-react';
import { get, patch, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { EQUIPEMENT_ETAT, EQUIPEMENT_TYPE_LABEL } from '../formation/statusMaps.js';

const EMPTY_DEPLOI = { article_id: '', salle_id: '', type_equipement: 'pc', designation: '', numero_serie: '', date_acquisition: '', date_installation: '' };

const MOUVEMENT_LABEL = {
  installation: 'Installation',
  transfert: 'Transfert',
  changement_etat: "Changement d'état",
};

const salleLabel = (s) => `${s.ecole_nom} — ${s.nom}`;

export default function Equipements() {
  const { can } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pays, setPays] = useState([]);
  const [paysFilter, setPaysFilter] = useState('');
  const [etatFilter, setEtatFilter] = useState('');
  const [selected, setSelected] = useState(null);

  const [salles, setSalles] = useState([]);
  const [articles, setArticles] = useState([]);
  const [deploiOpen, setDeploiOpen] = useState(false);
  const [deploi, setDeploi] = useState(EMPTY_DEPLOI);
  const [transfertSalle, setTransfertSalle] = useState('');
  const [commentaire, setCommentaire] = useState('');

  const canUpdate = can('logistique', 'update');
  const canCreate = can('logistique', 'create');

  useEffect(() => {
    get('/logistique/salles').then(setSalles).catch(() => {});
  }, []);

  const ouvrirDeploiement = () => {
    get('/logistique/articles-disponibles').then(setArticles).catch((e) => toast.error(e.message));
    setDeploi(EMPTY_DEPLOI);
    setDeploiOpen(true);
  };

  const deployer = async () => {
    try {
      await post('/logistique/equipements/deployer', deploi);
      toast.success('Équipement déployé et sorti du stock');
      setDeploiOpen(false);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const transferer = async () => {
    try {
      await post(`/logistique/equipements/${selected.id}/transferer`, { salle_id: transfertSalle, commentaire });
      toast.success('Équipement transféré');
      setTransfertSalle('');
      setCommentaire('');
      setSelected(await get(`/logistique/equipements/${selected.id}`));
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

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
      await patch(`/logistique/equipements/${selected.id}/etat`, { etat, commentaire });
      setCommentaire('');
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
        {canCreate && (
          <button className="btn-primary ml-auto" onClick={ouvrirDeploiement}>
            <PackageOpen size={18} /> Déployer depuis le stock
          </button>
        )}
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
              <div><dt className="text-slate-400">Article de stock</dt><dd className="text-slate-700">{selected.article_reference || selected.article_designation || '—'}</dd></div>
              <div><dt className="text-slate-400">Acquisition</dt><dd className="text-slate-700">{selected.date_acquisition ? new Date(selected.date_acquisition).toLocaleDateString('fr-FR') : '—'}</dd></div>
            </dl>

            {canUpdate && (
              <div>
                <label className="label">Commentaire (joint au prochain changement)</label>
                <input className="input" value={commentaire} onChange={(e) => setCommentaire(e.target.value)} placeholder="Ex. écran fissuré, renvoyé au siège…" />
              </div>
            )}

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

            {canUpdate && (
              <div>
                <label className="label">Transférer vers une autre salle</label>
                <div className="flex gap-2">
                  <select className="input" value={transfertSalle} onChange={(e) => setTransfertSalle(e.target.value)}>
                    <option value="">— Choisir —</option>
                    {salles.filter((s) => s.id !== selected.salle_id).map((s) => (
                      <option key={s.id} value={s.id}>{salleLabel(s)}</option>
                    ))}
                  </select>
                  <button className="btn-ghost" onClick={transferer} disabled={!transfertSalle}>Transférer</button>
                </div>
              </div>
            )}

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Historique des mouvements</h3>
              <ol className="space-y-2 border-l border-slate-200 pl-3 text-sm">
                {selected.sortie_stock && (
                  <li>
                    <p className="font-medium text-slate-700">Sortie de stock ({selected.sortie_stock.numero})</p>
                    <p className="text-xs text-slate-400">{new Date(selected.sortie_stock.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</p>
                  </li>
                )}
                {(selected.mouvements || []).map((m) => (
                  <li key={m.id}>
                    <p className="font-medium text-slate-700">{MOUVEMENT_LABEL[m.type] || m.type}</p>
                    {m.type === 'installation' && m.salle_apres_nom && (
                      <p className="text-slate-600">{m.ecole_apres_nom} — {m.salle_apres_nom}</p>
                    )}
                    {m.type === 'transfert' && (
                      <p className="text-slate-600">
                        {m.ecole_avant_nom ? `${m.ecole_avant_nom} — ${m.salle_avant_nom}` : '?'} → {m.ecole_apres_nom ? `${m.ecole_apres_nom} — ${m.salle_apres_nom}` : '?'}
                      </p>
                    )}
                    {m.type === 'changement_etat' && (
                      <p className="text-slate-600">
                        {EQUIPEMENT_ETAT[m.etat_avant]?.label || m.etat_avant} → {EQUIPEMENT_ETAT[m.etat_apres]?.label || m.etat_apres}
                      </p>
                    )}
                    {m.commentaire && <p className="text-xs italic text-slate-500">{m.commentaire}</p>}
                    <p className="text-xs text-slate-400">
                      {new Date(m.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                      {m.user_nom ? ` · ${m.user_nom}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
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

      <SlideOver open={deploiOpen} onClose={() => setDeploiOpen(false)} title="Déployer un équipement depuis le stock">
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Une unité de l'article est sortie du stock et l'équipement est créé dans la salle choisie : son historique part de l'entrée en stock.
          </p>
          <div>
            <label className="label">Article de stock</label>
            <select
              className="input"
              value={deploi.article_id}
              onChange={(e) => {
                const a = articles.find((x) => x.id === e.target.value);
                setDeploi({ ...deploi, article_id: e.target.value, designation: deploi.designation || a?.designation || '' });
              }}
            >
              <option value="">— Choisir —</option>
              {articles.map((a) => (
                <option key={a.id} value={a.id}>{a.reference ? `${a.reference} · ` : ''}{a.designation} ({Number(a.quantite_stock)} en stock)</option>
              ))}
            </select>
            {articles.length === 0 && <p className="mt-1 text-xs text-amber-600">Aucun article en stock.</p>}
          </div>
          <div>
            <label className="label">Salle de destination</label>
            <select className="input" value={deploi.salle_id} onChange={(e) => setDeploi({ ...deploi, salle_id: e.target.value })}>
              <option value="">— Choisir —</option>
              {salles.map((s) => <option key={s.id} value={s.id}>{s.pays} · {salleLabel(s)}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Type</label>
              <select className="input" value={deploi.type_equipement} onChange={(e) => setDeploi({ ...deploi, type_equipement: e.target.value })}>
                {Object.entries(EQUIPEMENT_TYPE_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className="label">N° de série</label>
              <input className="input" value={deploi.numero_serie} onChange={(e) => setDeploi({ ...deploi, numero_serie: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Désignation</label>
            <input className="input" value={deploi.designation} onChange={(e) => setDeploi({ ...deploi, designation: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Date d'acquisition</label>
              <input type="date" className="input" value={deploi.date_acquisition} onChange={(e) => setDeploi({ ...deploi, date_acquisition: e.target.value })} />
            </div>
            <div>
              <label className="label">Date d'installation</label>
              <input type="date" className="input" value={deploi.date_installation} onChange={(e) => setDeploi({ ...deploi, date_installation: e.target.value })} />
            </div>
          </div>
          <button className="btn-primary w-full" onClick={deployer} disabled={!deploi.article_id || !deploi.salle_id}>Déployer</button>
        </div>
      </SlideOver>
    </div>
  );
}
