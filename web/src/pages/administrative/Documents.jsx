import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Settings2 } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { uploadAttachments } from '../../lib/attachments.js';
import { flattenTree } from '../../lib/tree.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { DOCUMENT_STATUT } from './statusMaps.js';
import { RattachementSelect, TypesDocuments, libelleRattachement, versRattachement } from './documentsCommun.jsx';

const EMPTY_FORM = { type_document: 'contrat', titre: '', description: '', date_expiration: '', archive_id: '', rattachement: '' };

export default function Documents() {
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fichiers, setFichiers] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statutFilter, setStatutFilter] = useState('');
  const [archives, setArchives] = useState([]);

  const canCreate = can('administrative', 'create');
  const canUpdate = can('administrative', 'update');
  const [types, setTypes] = useState([]);
  const [typesOpen, setTypesOpen] = useState(false);
  const chargerTypes = () => get('/administrative/documents/types').then(setTypes).catch(() => {});
  useEffect(() => { chargerTypes(); }, []);
  const typesActifs = types.filter((t) => t.actif);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (typeFilter) params.set('type_document', typeFilter);
    if (statutFilter) params.set('statut', statutFilter);
    get(`/administrative/documents?${params}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [typeFilter, statutFilter]);
  useEffect(() => { get('/administrative/archives').then(setArchives).catch(() => {}); }, []);

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    const aEnvoyer = fichiers;
    try {
      const { rattachement, ...reste } = form;
      const payload = { ...reste, archive_id: form.archive_id || null, ...versRattachement(rattachement) };
      const created = await post('/administrative/documents', payload);
      setForm(EMPTY_FORM);
      setFichiers([]);
      setOpen(false);
      toast.success('Enregistré');
      load();
      if (aEnvoyer.length) {
        try {
          await uploadAttachments(aEnvoyer, { module_code: 'administrative', entity_type: 'document', entity_id: created.id });
        } catch (e) {
          toast.error(`Document enregistré, mais l'ajout des pièces jointes a échoué : ${e.message}`);
        }
      }
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const columns = [
    { key: 'numero', label: 'N°' },
    { key: 'titre', label: 'Titre' },
    { key: 'type_document', label: 'Type', render: (d) => d.type_libelle || d.type_document },
    { key: 'rattachement', label: 'Rattaché à', render: (d) => libelleRattachement(d) || '—' },
    { key: 'version', label: 'Version', render: (d) => `v${d.version}` },
    { key: 'date_document', label: 'Date', render: (d) => new Date(d.date_document).toLocaleDateString('fr-FR') },
    { key: 'archive_libelle', label: 'Dossier', render: (d) => d.archive_libelle || '—' },
    { key: 'statut', label: 'Statut', render: (d) => <StatusBadge status={d.statut} map={DOCUMENT_STATUT} /> },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{rows.length} document(s)</p>
        <div className="flex flex-wrap gap-2">
          {canUpdate && (
            <button className="btn-ghost" onClick={() => setTypesOpen(true)}>
              <Settings2 size={18} /> Types de documents
            </button>
          )}
          {canCreate && (
            <button className="btn-primary" onClick={() => setOpen(true)}>
              <Plus size={18} /> Nouveau document
            </button>
          )}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[14rem]">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Rechercher un titre…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            onBlur={load}
          />
        </div>
        <select className="input w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">Tous les types</option>
          {types.map((t) => <option key={t.code} value={t.code}>{t.libelle}</option>)}
        </select>
        <select className="input w-auto" value={statutFilter} onChange={(e) => setStatutFilter(e.target.value)}>
          <option value="">Tous les statuts</option>
          {Object.entries(DOCUMENT_STATUT).map(([code, s]) => <option key={code} value={code}>{s.label}</option>)}
        </select>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} onRowClick={(r) => navigate(`/modules/administrative/documents/${r.id}`)} emptyLabel="Aucun document enregistré." />

      <SlideOver open={typesOpen} onClose={() => setTypesOpen(false)} title="Types de documents">
        <TypesDocuments onChange={chargerTypes} />
      </SlideOver>

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouveau document">
        <div className="space-y-3">
          <div>
            <label className="label">Type</label>
            <select className="input" value={form.type_document} onChange={(e) => setForm({ ...form, type_document: e.target.value })}>
              {typesActifs.map((t) => <option key={t.code} value={t.code}>{t.libelle}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Titre</label>
            <input className="input" value={form.titre} onChange={(e) => setForm({ ...form, titre: e.target.value })} />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea className="input" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div>
            <label className="label">Rattaché à (optionnel)</label>
            <RattachementSelect value={form.rattachement} onChange={(v) => setForm({ ...form, rattachement: v })} />
          </div>
          <div>
            <label className="label">Date d'expiration (optionnel)</label>
            <input className="input" type="date" value={form.date_expiration} onChange={(e) => setForm({ ...form, date_expiration: e.target.value })} />
          </div>
          <div>
            <label className="label">Dossier</label>
            <select className="input" value={form.archive_id} onChange={(e) => setForm({ ...form, archive_id: e.target.value })}>
              <option value="">— Aucun —</option>
              {flattenTree(archives).map((a) => (
                <option key={a.id} value={a.id}>{'— '.repeat(a.depth)}{a.code} — {a.libelle}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Pièces jointes (PDF)</label>
            <input
              className="input"
              type="file"
              multiple
              accept="application/pdf"
              onChange={(e) => setFichiers(Array.from(e.target.files || []))}
            />
          </div>
          <button className="btn-primary w-full" onClick={submit} disabled={!form.titre.trim() || submitting}>
            {submitting ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
