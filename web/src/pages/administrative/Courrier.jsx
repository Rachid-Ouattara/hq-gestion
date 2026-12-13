import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, FileSpreadsheet, FileText, Lock, Mail, Plus, Search } from 'lucide-react';
import { downloadFile, get, ouvrirPdf, post } from '../../lib/api.js';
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
  confidentiel: false,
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
  const [imprimerAccuse, setImprimerAccuse] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [q, setQ] = useState('');
  const [statutFilter, setStatutFilter] = useState('');
  const [affectationOptions, setAffectationOptions] = useState([]);
  const [clients, setClients] = useState([]);

  const canCreate = can('administrative', 'create');
  const canUpdate = can('administrative', 'update');
  const labels = LABELS[sens];

  // Registre (arrivée/départ) : période par défaut = année en cours.
  const annee = new Date().getFullYear();
  const [registreOpen, setRegistreOpen] = useState(false);
  const [registre, setRegistre] = useState({ du: `${annee}-01-01`, au: `${annee}-12-31` });
  const [telechargement, setTelechargement] = useState('');
  const telechargerRegistre = async (format) => {
    setTelechargement(format);
    try {
      const params = new URLSearchParams({ sens, du: registre.du, au: registre.au, format });
      const nom = `registre-courrier-${sens === 'entrant' ? 'arrivee' : 'depart'}-${registre.du}_${registre.au}.${format}`;
      await downloadFile(`/administrative/courrier/registre?${params}`, nom);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setTelechargement('');
    }
  };

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({ sens });
    if (q) params.set('q', q);
    if (statutFilter === 'en_retard') params.set('en_retard', '1');
    else if (statutFilter === 'a_moi') params.set('imputes_a_moi', '1');
    else if (statutFilter) params.set('statut', statutFilter);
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
    // Onglet réservé dès le clic pour l'accusé de réception (voir ouvrirPdf).
    const onglet = sens === 'entrant' && imprimerAccuse ? window.open('', '_blank') : null;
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
      if (onglet) {
        await ouvrirPdf(`/administrative/courrier/${created.id}/accuse-reception`, `accuse-reception-${created.numero}.pdf`, onglet)
          .catch((e) => toast.error(`Accusé de réception indisponible : ${e.message}`));
      }
    } catch (e) {
      onglet?.close();
      toast.error(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const columns = [
    { key: 'numero', label: 'N°' },
    {
      key: 'objet',
      label: 'Objet',
      render: (r) => (
        <span className={`inline-flex items-center gap-1.5 ${r.acces_restreint ? 'italic text-slate-400' : ''}`}>
          {r.confidentiel && <Lock size={13} className="shrink-0 text-hq-orange-dark" aria-label="Confidentiel" />}
          {r.objet}
        </span>
      ),
    },
    { key: 'correspondant', label: labels.correspondant },
    { key: 'date_courrier', label: 'Date', render: (r) => new Date(r.date_courrier).toLocaleDateString('fr-FR') },
    {
      key: 'date_echeance',
      label: 'Échéance',
      render: (r) => (
        <span>
          {r.date_echeance ? new Date(r.date_echeance).toLocaleDateString('fr-FR') : '—'}
          {r.jours_retard > 0 && (
            <span className="ml-2 whitespace-nowrap rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
              En retard · {r.jours_retard} j
            </span>
          )}
        </span>
      ),
    },
    { key: 'priorite', label: 'Priorité', render: (r) => <StatusBadge status={r.priorite} map={COURRIER_PRIORITE} /> },
    { key: 'statut', label: 'Statut', render: (r) => <StatusBadge status={r.statut} map={COURRIER_STATUT} /> },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{rows.length} courrier(s)</p>
        <div className="flex flex-wrap gap-2">
          {canUpdate && (
            <button className="btn-ghost" onClick={() => setRegistreOpen(true)}>
              <BookOpen size={18} /> Registre
            </button>
          )}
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
          <option value="en_retard">En retard</option>
          <option value="a_moi">Qui me sont attribués</option>
          {Object.entries(COURRIER_STATUT).map(([code, s]) => <option key={code} value={code}>{s.label}</option>)}
        </select>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        onRowClick={(r) =>
          r.acces_restreint
            ? toast.error('Courrier confidentiel : accès réservé à la Direction et aux personnes concernées.')
            : navigate(`/modules/administrative/courrier/${r.id}`)
        }
        emptyLabel={`Aucun ${labels.title.toLowerCase()}.`}
      />

      <SlideOver
        open={registreOpen}
        onClose={() => setRegistreOpen(false)}
        title={sens === 'entrant' ? 'Registre du courrier arrivée' : 'Registre du courrier départ'}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-500">
            Liste chronologique des courriers {sens === 'entrant' ? 'reçus' : 'envoyés'} sur la période, avec leur numéro,
            {sens === 'entrant' ? ' expéditeur' : ' destinataire'}, objet, attribution, statut et
            {sens === 'entrant' ? ' réponses apportées' : ' courrier d’origine'}.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Du</label>
              <input type="date" className="input" value={registre.du} onChange={(e) => setRegistre({ ...registre, du: e.target.value })} />
            </div>
            <div>
              <label className="label">Au</label>
              <input type="date" className="input" value={registre.au} onChange={(e) => setRegistre({ ...registre, au: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button className="btn-primary" disabled={!!telechargement || !registre.du || !registre.au} onClick={() => telechargerRegistre('pdf')}>
              <FileText size={16} /> {telechargement === 'pdf' ? 'Préparation…' : 'PDF à imprimer'}
            </button>
            <button className="btn-ghost" disabled={!!telechargement || !registre.du || !registre.au} onClick={() => telechargerRegistre('xlsx')}>
              <FileSpreadsheet size={16} /> {telechargement === 'xlsx' ? 'Préparation…' : 'Excel'}
            </button>
          </div>
        </div>
      </SlideOver>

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
          {sens === 'entrant' && (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={imprimerAccuse} onChange={(e) => setImprimerAccuse(e.target.checked)} />
              Imprimer l'accusé de réception après l'enregistrement
            </label>
          )}
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.confidentiel}
              onChange={(e) => setForm({ ...form, confidentiel: e.target.checked })}
            />
            <span>
              <span className="flex items-center gap-1 font-medium text-slate-700"><Lock size={14} /> Confidentiel</span>
              <span className="text-xs text-slate-500">
                Objet, fiche et pièces jointes réservés à la Direction, à vous et à la personne assignée.
              </span>
            </span>
          </label>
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
