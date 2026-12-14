import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { flattenTree } from '../../lib/tree.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { ARCHIVE_STATUT, SORT_FINAL } from './statusMaps.js';

const EMPTY_FORM = {
  code: '',
  libelle: '',
  type_support: 'physique',
  emplacement: '',
  observations: '',
  parent_id: '',
  client_id: '',
  duree_conservation_ans: '',
  sort_final: '',
};

export default function Archives() {
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [q, setQ] = useState('');
  const [statutFilter, setStatutFilter] = useState('');
  const [clients, setClients] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const canCreate = can('administrative', 'create');

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (statutFilter === 'dua_echue') params.set('dua', 'echue');
    else if (statutFilter === 'pretes') params.set('prete', '1');
    else if (statutFilter) params.set('statut', statutFilter);
    get(`/administrative/archives?${params}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [statutFilter]);
  useEffect(() => { get('/commercial/clients?is_active=true').then(setClients).catch(() => {}); }, []);

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const payload = { ...form, parent_id: form.parent_id || null, client_id: form.client_id || null, duree_conservation_ans: form.duree_conservation_ans === '' ? null : Number(form.duree_conservation_ans), sort_final: form.sort_final || null };
      await post('/administrative/archives', payload);
      setForm(EMPTY_FORM);
      setOpen(false);
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const treeRows = flattenTree(rows);

  const columns = [
    { key: 'code', label: 'Code' },
    {
      key: 'libelle',
      label: 'Libellé',
      render: (a) => <span style={{ paddingLeft: a.depth * 16 }}>{a.libelle}</span>,
    },
    { key: 'client_nom', label: 'Client', render: (a) => a.client_nom || '—' },
    { key: 'type_support', label: 'Support', render: (a) => (a.type_support === 'physique' ? 'Physique' : 'Numérique') },
    { key: 'emplacement', label: 'Emplacement', render: (a) => a.emplacement || '—' },
    {
      key: 'statut',
      label: 'Statut',
      render: (a) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <StatusBadge status={a.statut} map={ARCHIVE_STATUT} />
          {a.dua_echue && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">Conservation échue</span>}
          {a.pret_id && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${a.pret_en_retard ? 'bg-red-50 text-red-600' : 'bg-hq-blue-light text-hq-blue'}`}>
              Prêté à {a.pret_emprunteur_nom}
            </span>
          )}
        </span>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{rows.length} dossier(s) d'archive</p>
        {canCreate && (
          <button className="btn-primary" onClick={() => setOpen(true)}>
            <Plus size={18} /> Nouveau dossier
          </button>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[14rem]">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Rechercher un code, un libellé…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            onBlur={load}
          />
        </div>
        <select className="input w-auto" value={statutFilter} onChange={(e) => setStatutFilter(e.target.value)}>
          <option value="">Tous les statuts</option>
          {Object.entries(ARCHIVE_STATUT).map(([code, s]) => <option key={code} value={code}>{s.label}</option>)}
          <option value="dua_echue">Durée de conservation échue</option>
          <option value="pretes">En prêt</option>
        </select>
      </div>

      <DataTable columns={columns} rows={treeRows} loading={loading} onRowClick={(r) => navigate(`/modules/administrative/archives/${r.id}`)} emptyLabel="Aucun dossier d'archive." />

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouveau dossier d'archive">
        <div className="space-y-3">
          <div>
            <label className="label">Code</label>
            <input className="input" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Ex. ARC-RH-2026" />
          </div>
          <div>
            <label className="label">Libellé</label>
            <input className="input" value={form.libelle} onChange={(e) => setForm({ ...form, libelle: e.target.value })} />
          </div>
          <div>
            <label className="label">Support</label>
            <select className="input" value={form.type_support} onChange={(e) => setForm({ ...form, type_support: e.target.value })}>
              <option value="physique">Physique</option>
              <option value="numerique">Numérique</option>
            </select>
          </div>
          <div>
            <label className="label">Emplacement</label>
            <input className="input" placeholder="Ex. Armoire 3, Étagère B" value={form.emplacement} onChange={(e) => setForm({ ...form, emplacement: e.target.value })} />
          </div>
          <div>
            <label className="label">Observations</label>
            <textarea className="input" rows={2} value={form.observations} onChange={(e) => setForm({ ...form, observations: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Dossier parent</label>
              <select className="input" value={form.parent_id} onChange={(e) => setForm({ ...form, parent_id: e.target.value })}>
                <option value="">— Aucun (dossier racine) —</option>
                {flattenTree(rows).map((a) => (
                  <option key={a.id} value={a.id}>{'— '.repeat(a.depth)}{a.code} — {a.libelle}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Client</label>
              <select className="input" value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })}>
                <option value="">— Aucun (dossier interne) —</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Conservation (années après clôture)</label>
              <input type="number" min="0" max="100" className="input" placeholder="Ex. 10" value={form.duree_conservation_ans} onChange={(e) => setForm({ ...form, duree_conservation_ans: e.target.value })} />
            </div>
            <div>
              <label className="label">Sort final</label>
              <select className="input" value={form.sort_final} onChange={(e) => setForm({ ...form, sort_final: e.target.value })}>
                <option value="">— À définir —</option>
                {Object.entries(SORT_FINAL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </div>
          </div>
          <button className="btn-primary w-full" onClick={submit} disabled={!form.code.trim() || !form.libelle.trim() || submitting}>
            {submitting ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
