import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, UserCog } from 'lucide-react';
import { get, post, patch } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { ENTITE_TYPE_LABEL, SITE_TYPE_LABEL } from './statusMaps.js';

const SUB_TABS = [
  { key: 'entites', label: 'Entités' },
  { key: 'sites', label: 'Sites' },
  { key: 'postes', label: 'Postes (référentiel)' },
  { key: 'organigramme', label: 'Organigramme' },
];

const PARENT_TYPE_ATTENDU = { direction: null, departement: 'direction', service: 'departement' };
const EMPTY_ENTITE = { nom: '', type: 'direction', parent_id: '', responsable_id: '' };
const EMPTY_SITE = { nom: '', type: 'siege', ville: '', adresse: '' };
const EMPTY_POSTE = { intitule: '', categorie: '', echelon: '', fiche_poste: '', entite_id: '' };
const EMPTY_INTERIM = { interimaire_id: '', date_debut: '', date_fin: '' };

function buildTree(rows) {
  const byParent = {};
  for (const r of rows) {
    const key = r.parent_id || 'root';
    (byParent[key] = byParent[key] || []).push(r);
  }
  const attach = (nodes) => nodes.map((n) => ({ ...n, children: attach(byParent[n.id] || []) }));
  return attach(byParent.root || []);
}

function EntiteNode({ node, depth, onSelect, selectedId }) {
  return (
    <div>
      <button
        onClick={() => onSelect(node.id)}
        style={{ paddingLeft: `${depth * 20}px` }}
        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 ${
          selectedId === node.id ? 'bg-hq-blue-light/40' : ''
        }`}
      >
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-400">{ENTITE_TYPE_LABEL[node.type]}</span>
          <span className={node.is_active ? 'text-slate-700' : 'text-slate-400 line-through'}>{node.nom}</span>
        </span>
        <span className="text-xs text-slate-400">
          {node.responsable_nom ? `${node.responsable_nom} ${node.responsable_prenom}` : 'Sans responsable'}
        </span>
      </button>
      {node.children.map((c) => (
        <EntiteNode key={c.id} node={c} depth={depth + 1} onSelect={onSelect} selectedId={selectedId} />
      ))}
    </div>
  );
}

function Entites() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'admin';
  const [rows, setRows] = useState([]);
  const [employes, setEmployes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_ENTITE);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [interimOpen, setInterimOpen] = useState(false);
  const [interimForm, setInterimForm] = useState(EMPTY_INTERIM);

  const load = () => get('/rh/entites').then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);
  useEffect(() => { get('/rh/employes?statut=actif').then(setEmployes).catch(() => {}); }, []);

  const loadDetail = (id) => {
    setSelectedId(id);
    get(`/rh/entites/${id}`).then(setDetail).catch((e) => toast.error(e.message));
  };

  const parentsPossibles = rows.filter((r) => r.type === PARENT_TYPE_ATTENDU[form.type]);

  const submit = async () => {
    try {
      await post('/rh/entites', {
        nom: form.nom,
        type: form.type,
        parent_id: form.parent_id || null,
        responsable_id: form.responsable_id || null,
      });
      setForm(EMPTY_ENTITE);
      setOpen(false);
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const changerResponsable = async (responsableId) => {
    try {
      await patch(`/rh/entites/${selectedId}`, { responsable_id: responsableId || null });
      toast.success('Mis à jour');
      load();
      loadDetail(selectedId);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const toggleActif = async () => {
    try {
      await patch(`/rh/entites/${selectedId}/statut`, { is_active: !detail.is_active });
      toast.success('Mis à jour');
      load();
      loadDetail(selectedId);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const submitInterim = async () => {
    try {
      await post('/rh/interims', { entite_id: selectedId, ...interimForm });
      setInterimForm(EMPTY_INTERIM);
      setInterimOpen(false);
      toast.success('Enregistré');
      loadDetail(selectedId);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const tree = buildTree(rows);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <section className="card p-5 lg:col-span-2">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Arborescence</h2>
          {isAdmin && (
            <button className="btn-ghost !py-1.5 text-xs" onClick={() => setOpen(true)}>
              <Plus size={14} /> Nouvelle entité
            </button>
          )}
        </div>
        {loading ? (
          <p className="text-sm text-slate-400">Chargement…</p>
        ) : tree.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">Aucune entité créée.</p>
        ) : (
          <div>
            {tree.map((n) => (
              <EntiteNode key={n.id} node={n} depth={0} onSelect={loadDetail} selectedId={selectedId} />
            ))}
          </div>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Détail</h2>
        {!detail ? (
          <p className="text-sm text-slate-400">Sélectionnez une entité dans l'arborescence.</p>
        ) : (
          <div className="space-y-4 text-sm">
            <div>
              <p className="text-xs text-slate-400">{ENTITE_TYPE_LABEL[detail.type]}</p>
              <p className="font-medium text-slate-700">{detail.nom}</p>
            </div>
            <div>
              <label className="label">Responsable</label>
              {isAdmin ? (
                <select className="input" value={detail.responsable_id || ''} onChange={(e) => changerResponsable(e.target.value)}>
                  <option value="">— Aucun —</option>
                  {employes.map((e) => <option key={e.id} value={e.id}>{e.nom} {e.prenom}</option>)}
                </select>
              ) : (
                <p className="text-slate-700">{detail.responsable_nom ? `${detail.responsable_nom} ${detail.responsable_prenom}` : '—'}</p>
              )}
            </div>
            {isAdmin && (
              <button className="btn-ghost w-full !py-1.5 text-xs" onClick={toggleActif}>
                {detail.is_active ? 'Désactiver' : 'Activer'}
              </button>
            )}

            <div className="border-t border-slate-100 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Intérim</h3>
                {detail.responsable_id && (
                  <button className="flex items-center gap-1 text-xs text-hq-blue hover:underline" onClick={() => setInterimOpen(true)}>
                    <UserCog size={13} /> Désigner
                  </button>
                )}
              </div>
              {!detail.responsable_id && <p className="text-xs text-slate-400">Aucun responsable désigné.</p>}
              {detail.interims?.map((i) => (
                <div key={i.id} className="mb-1 rounded-lg bg-slate-50 p-2 text-xs">
                  <p className="text-slate-700">{i.interimaire_nom} {i.interimaire_prenom} (intérim de {i.titulaire_nom} {i.titulaire_prenom})</p>
                  <p className="text-slate-400">{new Date(i.date_debut).toLocaleDateString('fr-FR')} → {new Date(i.date_fin).toLocaleDateString('fr-FR')}</p>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-100 pt-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Historique</h3>
              {(!detail.historique || detail.historique.length === 0) && <p className="text-xs text-slate-400">Aucune modification enregistrée.</p>}
              {detail.historique?.map((h) => (
                <p key={h.id} className="mb-1 text-xs text-slate-500">
                  {new Date(h.date_effet).toLocaleDateString('fr-FR')} — {h.champ} modifié par {h.created_by_nom || '—'}
                </p>
              ))}
            </div>
          </div>
        )}
      </section>

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouvelle entité">
        <div className="space-y-3">
          <div>
            <label className="label">Nom</label>
            <input className="input" value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} />
          </div>
          <div>
            <label className="label">Type</label>
            <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value, parent_id: '' })}>
              {Object.entries(ENTITE_TYPE_LABEL).map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
          </div>
          {PARENT_TYPE_ATTENDU[form.type] && (
            <div>
              <label className="label">Parent ({ENTITE_TYPE_LABEL[PARENT_TYPE_ATTENDU[form.type]]})</label>
              <select className="input" value={form.parent_id} onChange={(e) => setForm({ ...form, parent_id: e.target.value })}>
                <option value="">Sélectionner…</option>
                {parentsPossibles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="label">Responsable (optionnel)</label>
            <select className="input" value={form.responsable_id} onChange={(e) => setForm({ ...form, responsable_id: e.target.value })}>
              <option value="">— Aucun —</option>
              {employes.map((e) => <option key={e.id} value={e.id}>{e.nom} {e.prenom}</option>)}
            </select>
          </div>
          <button
            className="btn-primary w-full"
            onClick={submit}
            disabled={!form.nom.trim() || (PARENT_TYPE_ATTENDU[form.type] && !form.parent_id)}
          >
            Enregistrer
          </button>
        </div>
      </SlideOver>

      <SlideOver open={interimOpen} onClose={() => setInterimOpen(false)} title="Désigner un intérimaire">
        <div className="space-y-3">
          <p className="text-sm text-slate-500">
            Intérim de {detail?.responsable_nom} {detail?.responsable_prenom} sur « {detail?.nom} ».
          </p>
          <div>
            <label className="label">Intérimaire</label>
            <select className="input" value={interimForm.interimaire_id} onChange={(e) => setInterimForm({ ...interimForm, interimaire_id: e.target.value })}>
              <option value="">Sélectionner…</option>
              {employes.filter((e) => e.id !== detail?.responsable_id).map((e) => (
                <option key={e.id} value={e.id}>{e.nom} {e.prenom}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Du</label>
              <input className="input" type="date" value={interimForm.date_debut} onChange={(e) => setInterimForm({ ...interimForm, date_debut: e.target.value })} />
            </div>
            <div>
              <label className="label">Au</label>
              <input className="input" type="date" value={interimForm.date_fin} onChange={(e) => setInterimForm({ ...interimForm, date_fin: e.target.value })} />
            </div>
          </div>
          <button
            className="btn-primary w-full"
            onClick={submitInterim}
            disabled={!interimForm.interimaire_id || !interimForm.date_debut || !interimForm.date_fin}
          >
            Enregistrer
          </button>
        </div>
      </SlideOver>
    </div>
  );
}

function Sites() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'admin';
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_SITE);

  const load = () => get('/rh/sites').then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);

  const submit = async () => {
    try {
      await post('/rh/sites', form);
      setForm(EMPTY_SITE);
      setOpen(false);
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const toggleActif = async (row) => {
    try {
      await patch(`/rh/sites/${row.id}/statut`, { is_active: !row.is_active });
      toast.success('Mis à jour');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const columns = [
    { key: 'nom', label: 'Nom' },
    { key: 'type', label: 'Type', render: (s) => SITE_TYPE_LABEL[s.type] || s.type },
    { key: 'ville', label: 'Ville' },
    { key: 'adresse', label: 'Adresse', render: (s) => s.adresse || '—' },
    {
      key: 'is_active',
      label: 'Statut',
      render: (s) => (
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
          {s.is_active ? 'Actif' : 'Inactif'}
        </span>
      ),
    },
    ...(isAdmin ? [{
      key: 'actions',
      label: '',
      render: (s) => (
        <button className="text-xs text-hq-blue hover:underline" onClick={() => toggleActif(s)}>
          {s.is_active ? 'Désactiver' : 'Activer'}
        </button>
      ),
    }] : []),
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{rows.length} site(s)</p>
        {isAdmin && (
          <button className="btn-primary" onClick={() => setOpen(true)}>
            <Plus size={18} /> Nouveau site
          </button>
        )}
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} emptyLabel="Aucun site enregistré." />

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouveau site">
        <div className="space-y-3">
          <div>
            <label className="label">Nom</label>
            <input className="input" value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} placeholder="Ex. Siège Ouagadougou" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Type</label>
              <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {Object.entries(SITE_TYPE_LABEL).map(([code, label]) => (
                  <option key={code} value={code}>{label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Ville</label>
              <input className="input" value={form.ville} onChange={(e) => setForm({ ...form, ville: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Adresse (optionnel)</label>
            <input className="input" value={form.adresse} onChange={(e) => setForm({ ...form, adresse: e.target.value })} />
          </div>
          <button className="btn-primary w-full" onClick={submit} disabled={!form.nom.trim() || !form.ville.trim()}>
            Enregistrer
          </button>
        </div>
      </SlideOver>
    </div>
  );
}

function PostesReferentiel() {
  const { can } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [entites, setEntites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_POSTE);

  const canCreate = can('rh', 'create');

  const load = () => get('/rh/postes-referentiel').then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);
  useEffect(() => { get('/rh/entites').then(setEntites).catch(() => {}); }, []);

  const submit = async () => {
    try {
      await post('/rh/postes-referentiel', { ...form, entite_id: form.entite_id || null });
      setForm(EMPTY_POSTE);
      setOpen(false);
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const columns = [
    { key: 'intitule', label: 'Intitulé' },
    { key: 'categorie', label: 'Catégorie', render: (p) => p.categorie || '—' },
    { key: 'echelon', label: 'Échelon', render: (p) => p.echelon || '—' },
    { key: 'entite_nom', label: 'Entité', render: (p) => p.entite_nom || '—' },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{rows.length} poste(s) référencé(s)</p>
        {canCreate && (
          <button className="btn-primary" onClick={() => setOpen(true)}>
            <Plus size={18} /> Nouveau poste
          </button>
        )}
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} emptyLabel="Aucun poste référencé." />

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouveau poste (référentiel)">
        <div className="space-y-3">
          <div>
            <label className="label">Intitulé</label>
            <input className="input" value={form.intitule} onChange={(e) => setForm({ ...form, intitule: e.target.value })} placeholder="Ex. Développeur Senior" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Catégorie</label>
              <input className="input" value={form.categorie} onChange={(e) => setForm({ ...form, categorie: e.target.value })} placeholder="Ex. Cadre" />
            </div>
            <div>
              <label className="label">Échelon</label>
              <input className="input" value={form.echelon} onChange={(e) => setForm({ ...form, echelon: e.target.value })} placeholder="Ex. C3" />
            </div>
          </div>
          <div>
            <label className="label">Entité (optionnel)</label>
            <select className="input" value={form.entite_id} onChange={(e) => setForm({ ...form, entite_id: e.target.value })}>
              <option value="">— Aucune —</option>
              {entites.map((e) => <option key={e.id} value={e.id}>{e.nom}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Fiche de poste (optionnel)</label>
            <textarea className="input" rows={4} value={form.fiche_poste} onChange={(e) => setForm({ ...form, fiche_poste: e.target.value })} />
          </div>
          <button className="btn-primary w-full" onClick={submit} disabled={!form.intitule.trim()}>
            Enregistrer
          </button>
        </div>
      </SlideOver>
    </div>
  );
}

function OrganigrammeNode({ node }) {
  return (
    <div className="flex flex-col items-center">
      <div className="card min-w-[180px] px-4 py-3 text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-slate-400">{ENTITE_TYPE_LABEL[node.type]}</p>
        <p className="text-sm font-semibold text-hq-blue">{node.nom}</p>
        <p className="text-xs text-slate-500">
          {node.responsable_nom ? `${node.responsable_nom} ${node.responsable_prenom}` : 'Sans responsable'}
        </p>
      </div>
      {node.children.length > 0 && (
        <>
          <div className="h-4 w-px bg-slate-300" />
          <div className="flex gap-6 border-t border-slate-300 pt-4">
            {node.children.map((c) => <OrganigrammeNode key={c.id} node={c} />)}
          </div>
        </>
      )}
    </div>
  );
}

function Organigramme() {
  const toast = useToast();
  const [rows, setRows] = useState(null);

  useEffect(() => { get('/rh/entites').then(setRows).catch((e) => toast.error(e.message)); }, []);

  if (!rows) return <p className="text-sm text-slate-400">Chargement…</p>;
  const tree = buildTree(rows.filter((r) => r.is_active));

  return (
    <div className="card overflow-x-auto p-8">
      {tree.length === 0 ? (
        <p className="text-center text-sm text-slate-400">Aucune entité active.</p>
      ) : (
        <div className="flex justify-center gap-10">
          {tree.map((n) => <OrganigrammeNode key={n.id} node={n} />)}
        </div>
      )}
      <p className="mt-6 text-center text-xs text-slate-400">
        Les employés par entité apparaîtront ici une fois le dossier du personnel rattaché à l'organisation.
      </p>
    </div>
  );
}

export default function Organisation() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = SUB_TABS.some((t) => t.key === searchParams.get('tab')) ? searchParams.get('tab') : 'entites';

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2 rounded-lg bg-slate-100 p-1 w-fit">
        {SUB_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setSearchParams(t.key === 'entites' ? {} : { tab: t.key })}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              tab === t.key ? 'bg-white text-hq-blue shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'entites' ? <Entites /> : tab === 'sites' ? <Sites /> : tab === 'postes' ? <PostesReferentiel /> : <Organigramme />}
    </div>
  );
}
