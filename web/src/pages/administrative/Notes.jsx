import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { uploadAttachments } from '../../lib/attachments.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { NOTE_STATUT } from './statusMaps.js';
import DestinatairesPicker, { CIBLES_VIDES } from './DestinatairesPicker.jsx';

const EMPTY_FORM = { objet: '', contenu: '', destinataires: '', tout_le_personnel: true, cibles: CIBLES_VIDES };

export default function Notes() {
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
  const [statutFilter, setStatutFilter] = useState('');

  const canCreate = can('administrative', 'create');

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (statutFilter) params.set('statut', statutFilter);
    get(`/administrative/notes?${params}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [statutFilter]);

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    const aEnvoyer = fichiers;
    try {
      const created = await post('/administrative/notes', form);
      setForm(EMPTY_FORM);
      setFichiers([]);
      setOpen(false);
      toast.success('Enregistré');
      load();
      if (aEnvoyer.length) {
        try {
          await uploadAttachments(aEnvoyer, { module_code: 'administrative', entity_type: 'note', entity_id: created.id });
        } catch (e) {
          toast.error(`Note enregistrée, mais l'ajout des pièces jointes a échoué : ${e.message}`);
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
    { key: 'objet', label: 'Objet' },
    { key: 'destinataires', label: 'Destinataires', render: (n) => n.destinataires || '—' },
    {
      key: 'lecture',
      label: 'Lecture',
      render: (n) =>
        n.statut !== 'diffusee' || !n.nb_destinataires ? (
          '—'
        ) : (
          <span className={`whitespace-nowrap text-xs font-medium ${n.nb_lus === n.nb_destinataires ? 'text-emerald-700' : 'text-slate-600'}`}>
            {n.nb_lus}/{n.nb_destinataires} lu{n.nb_lus > 1 ? 's' : ''}
          </span>
        ),
    },
    { key: 'date_note', label: 'Date', render: (n) => new Date(n.date_note).toLocaleDateString('fr-FR') },
    { key: 'statut', label: 'Statut', render: (n) => <StatusBadge status={n.statut} map={NOTE_STATUT} /> },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{rows.length} note(s)</p>
        {canCreate && (
          <button className="btn-primary" onClick={() => setOpen(true)}>
            <Plus size={18} /> Nouvelle note
          </button>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[14rem]">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Rechercher un objet…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            onBlur={load}
          />
        </div>
        <select className="input w-auto" value={statutFilter} onChange={(e) => setStatutFilter(e.target.value)}>
          <option value="">Tous les statuts</option>
          {Object.entries(NOTE_STATUT).map(([code, s]) => <option key={code} value={code}>{s.label}</option>)}
        </select>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} onRowClick={(r) => navigate(`/modules/administrative/notes/${r.id}`)} emptyLabel="Aucune note enregistrée." />

      <SlideOver open={open} onClose={() => setOpen(false)} title="Nouvelle note de service">
        <div className="space-y-3">
          <div>
            <label className="label">Objet</label>
            <input className="input" value={form.objet} onChange={(e) => setForm({ ...form, objet: e.target.value })} />
          </div>
          <div>
            <label className="label">Destinataires</label>
            <DestinatairesPicker
              value={{ tout_le_personnel: form.tout_le_personnel, cibles: form.cibles }}
              onChange={(v) => setForm({ ...form, ...v })}
            />
          </div>
          <div>
            <label className="label">Libellé des destinataires (optionnel)</label>
            <input className="input" placeholder="Ex. Tous les chefs de service — sinon généré automatiquement" value={form.destinataires} onChange={(e) => setForm({ ...form, destinataires: e.target.value })} />
          </div>
          <div>
            <label className="label">Contenu</label>
            <textarea className="input" rows={5} value={form.contenu} onChange={(e) => setForm({ ...form, contenu: e.target.value })} />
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
          <button className="btn-primary w-full" onClick={submit} disabled={!form.objet.trim() || !form.contenu.trim() || submitting}>
            {submitting ? 'Enregistrement…' : 'Enregistrer en brouillon'}
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
