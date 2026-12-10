import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Plus, Search } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { uploadAttachments } from '../../lib/attachments.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import { COURRIER_STATUT, COURRIER_PRIORITE } from './statusMaps.js';

const LABELS = {
  entrant: { title: 'Courrier entrant', action: 'Nouveau courrier entrant', correspondant: 'Expéditeur' },
  sortant: { title: 'Courrier sortant', action: 'Nouveau courrier sortant', correspondant: 'Destinataire' },
};

const EMPTY_FORM = {
  objet: '',
  correspondant: '',
  mode_transmission: '',
  observations: '',
  priorite: 'normale',
  date_echeance: '',
  assigne_a: '',
  client_id: '',
};

export default function Courrier({ sens }) {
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
  const [affectationOptions, setAffectationOptions] = useState([]);
  const [clients, setClients] = useState([]);

  const canCreate = can('administrative', 'create');
  const canUpdate = can('administrative', 'update');
  const labels = LABELS[sens];

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({ sens });
    if (q) params.set('q', q);
    if (statutFilter) params.set('statut', statutFilter);
    get(`/administrative/courrier?${params}`).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [sens, statutFilter]);

  const [webmailUrl, setWebmailUrl] = useState('');
  useEffect(() => {
    get('/settings/entreprise')
      .then((p) => setWebmailUrl(/^https?:\/\//i.test(p?.webmail_url || '') ? p.webmail_url : ''))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!canUpdate) return;
    get('/administrative/courrier/affectation-options').then(setAffectationOptions).catch(() => {});
  }, [canUpdate]);

  useEffect(() => {
    if (sens !== 'sortant') return;
    get('/commercial/clients?is_active=true').then(setClients).catch(() => {});
  }, [sens]);

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    const aEnvoyer = fichiers;
    try {
      const payload = { ...form, sens, date_echeance: form.date_echeance || null, assigne_a: form.assigne_a || null, client_id: form.client_id || null };
      const created = await post('/administrative/courrier', payload);
      setForm(EMPTY_FORM);
      setFichiers([]);
      setOpen(false);
      toast.success('Enregistré');
      load();
      if (aEnvoyer.length) {
        try {
          await uploadAttachments(aEnvoyer, { module_code: 'administrative', entity_type: 'courrier', entity_id: created.id });
        } catch (e) {
          toast.error(`Courrier enregistré, mais l'ajout des pièces jointes a échoué : ${e.message}`);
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
    { key: 'correspondant', label: labels.correspondant },
    { key: 'date_courrier', label: 'Date', render: (r) => new Date(r.date_courrier).toLocaleDateString('fr-FR') },
    {
      key: 'date_echeance',
      label: 'Échéance',
      render: (r) => (r.date_echeance ? new Date(r.date_echeance).toLocaleDateString('fr-FR') : '—'),
    },
    { key: 'priorite', label: 'Priorité', render: (r) => <StatusBadge status={r.priorite} map={COURRIER_PRIORITE} /> },
    { key: 'statut', label: 'Statut', render: (r) => <StatusBadge status={r.statut} map={COURRIER_STATUT} /> },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{rows.length} courrier(s)</p>
        <div className="flex flex-wrap gap-2">
          {webmailUrl && (
            <a className="btn-ghost" href={webmailUrl} target="_blank" rel="noopener noreferrer">
              <Mail size={18} /> Ouvrir la messagerie
            </a>
          )}
          {canCreate && (
            <button className="btn-primary" onClick={() => setOpen(true)}>
              <Plus size={18} /> {labels.action}
            </button>
          )}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[14rem]">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Rechercher un objet, un correspondant…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            onBlur={load}
          />
        </div>
        <select className="input w-auto" value={statutFilter} onChange={(e) => setStatutFilter(e.target.value)}>
          <option value="">Tous les statuts</option>
          {Object.entries(COURRIER_STATUT).map(([code, s]) => <option key={code} value={code}>{s.label}</option>)}
        </select>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} onRowClick={(r) => navigate(`/modules/administrative/courrier/${r.id}`)} emptyLabel={`Aucun ${labels.title.toLowerCase()}.`} />

      <SlideOver open={open} onClose={() => setOpen(false)} title={labels.action}>
        <div className="space-y-3">
          <div>
            <label className="label">Objet</label>
            <input className="input" value={form.objet} onChange={(e) => setForm({ ...form, objet: e.target.value })} />
          </div>
          <div>
            <label className="label">{labels.correspondant}</label>
            <input className="input" value={form.correspondant} onChange={(e) => setForm({ ...form, correspondant: e.target.value })} />
          </div>
          {sens === 'sortant' && (
            <div>
              <label className="label">Client (optionnel)</label>
              <select className="input" value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })}>
                <option value="">— Aucun —</option>
                {clients.map((cl) => <option key={cl.id} value={cl.id}>{cl.nom}</option>)}
              </select>
              <p className="mt-1 text-xs text-slate-400">
                Lier ce courrier à un client pré-remplit son e-mail à l'étape d'envoi.
              </p>
            </div>
          )}
          <div>
            <label className="label">Mode de transmission</label>
            <input className="input" placeholder="Physique, e-mail, fax…" value={form.mode_transmission} onChange={(e) => setForm({ ...form, mode_transmission: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Priorité</label>
              <select className="input" value={form.priorite} onChange={(e) => setForm({ ...form, priorite: e.target.value })}>
                {Object.entries(COURRIER_PRIORITE).map(([code, p]) => <option key={code} value={code}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Échéance de traitement</label>
              <input type="date" className="input" value={form.date_echeance} onChange={(e) => setForm({ ...form, date_echeance: e.target.value })} />
            </div>
          </div>
          {canUpdate && (
            <div>
              <label className="label">Assigné à</label>
              <select className="input" value={form.assigne_a} onChange={(e) => setForm({ ...form, assigne_a: e.target.value })}>
                <option value="">Non assigné</option>
                {affectationOptions.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="label">Observations</label>
            <textarea className="input" rows={2} value={form.observations} onChange={(e) => setForm({ ...form, observations: e.target.value })} />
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
          <button className="btn-primary w-full" onClick={submit} disabled={!form.objet.trim() || !form.correspondant.trim() || submitting}>
            {submitting ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
