import { useEffect, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { get, ouvrirPdf, post } from '../../lib/api.js';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { STATUT_ATTESTATION, TYPE_ATTESTATION } from '../administrative/attestationsCommun.js';

const VIDE = { type: 'travail', motif: '' };

/** Espace libre-service : demander une attestation et télécharger celles délivrées. */
export default function MesAttestations() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(VIDE);

  const load = () => get('/administrative/attestations').then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const demander = async () => {
    try {
      await post('/administrative/attestations', form);
      toast.success('Demande envoyée au secrétariat');
      setForm(VIDE);
      setOpen(false);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const columns = [
    { key: 'numero', label: 'N°' },
    { key: 'type', label: 'Attestation', render: (r) => TYPE_ATTESTATION[r.type] },
    { key: 'created_at', label: 'Demandée le', render: (r) => new Date(r.created_at).toLocaleDateString('fr-FR') },
    {
      key: 'statut',
      label: 'Statut',
      render: (r) => (
        <div>
          <StatusBadge status={r.statut} map={STATUT_ATTESTATION} />
          {r.statut === 'rejetee' && r.commentaire && <p className="mt-1 text-xs text-red-600">{r.commentaire}</p>}
        </div>
      ),
    },
    {
      key: 'pdf',
      label: '',
      render: (r) =>
        r.statut === 'delivree' && (
          <button
            className="btn-ghost !py-1 text-xs"
            onClick={() => ouvrirPdf(`/administrative/attestations/${r.id}/pdf`, `${r.numero}.pdf`).catch((e) => toast.error(e.message))}
          >
            <Download size={14} /> Télécharger
          </button>
        ),
    },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{rows.length} demande(s)</p>
        <button className="btn-primary" onClick={() => setOpen(true)}>
          <Plus size={18} /> Demander une attestation
        </button>
      </div>
      <DataTable columns={columns} rows={rows} loading={loading} emptyLabel="Aucune demande d'attestation." />

      <SlideOver open={open} onClose={() => setOpen(false)} title="Demander une attestation">
        <div className="space-y-3">
          <div>
            <label className="label">Type d'attestation</label>
            <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {Object.entries(TYPE_ATTESTATION).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Motif {form.type === 'autre' ? '' : '(facultatif)'}</label>
            <textarea
              className="input"
              rows={3}
              placeholder="Ex. Dossier de demande de visa, ouverture de compte bancaire…"
              value={form.motif}
              onChange={(e) => setForm({ ...form, motif: e.target.value })}
            />
          </div>
          <p className="text-xs text-slate-500">L'attestation est rédigée à partir de votre dossier RH, puis signée et délivrée par le secrétariat. Vous serez notifié dès qu'elle sera prête.</p>
          <button className="btn-primary w-full" onClick={demander} disabled={form.type === 'autre' && form.motif.trim().length < 3}>
            Envoyer la demande
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
