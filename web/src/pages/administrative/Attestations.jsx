import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, XCircle } from 'lucide-react';
import { get, ouvrirPdf, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { STATUT_ATTESTATION, TYPE_ATTESTATION } from './attestationsCommun.js';

const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '—');

/** Demandes d'attestation des employés : traitement par le secrétariat. */
export default function Attestations() {
  const { can } = useAuth();
  const toast = useToast();
  const canUpdate = can('administrative', 'update');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statut, setStatut] = useState('soumise');
  const [detail, setDetail] = useState(null);
  const [signataires, setSignataires] = useState([]);
  const [delivrance, setDelivrance] = useState({ signataire_id: '', signataire_titre: '', lieu: '' });
  const [motifRefus, setMotifRefus] = useState('');
  const [occupe, setOccupe] = useState(false);

  const load = useCallback(() => {
    get(`/administrative/attestations${statut ? `?statut=${statut}` : ''}`)
      .then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statut]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (canUpdate) get('/administrative/courrier/affectation-options').then(setSignataires).catch(() => {});
  }, [canUpdate]);

  const ouvrir = async (r) => {
    try {
      setDetail(await get(`/administrative/attestations/${r.id}`));
      setMotifRefus('');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const delivrer = async () => {
    setOccupe(true);
    try {
      await post(`/administrative/attestations/${detail.id}/delivrer`, delivrance);
      toast.success('Attestation délivrée — le demandeur est notifié');
      setDetail(await get(`/administrative/attestations/${detail.id}`));
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setOccupe(false);
    }
  };

  const rejeter = async () => {
    setOccupe(true);
    try {
      await post(`/administrative/attestations/${detail.id}/rejeter`, { commentaire: motifRefus });
      toast.success('Demande refusée — le demandeur est notifié');
      setDetail(null);
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setOccupe(false);
    }
  };

  const telecharger = (a) => ouvrirPdf(`/administrative/attestations/${a.id}/pdf`, `${a.numero}.pdf`).catch((e) => toast.error(e.message));

  const columns = [
    { key: 'numero', label: 'N°' },
    { key: 'employe', label: 'Employé', render: (r) => `${r.prenom} ${r.nom}` },
    { key: 'type', label: 'Type', render: (r) => TYPE_ATTESTATION[r.type] },
    { key: 'created_at', label: 'Demandée le', render: (r) => dateFr(r.created_at) },
    { key: 'statut', label: 'Statut', render: (r) => <StatusBadge status={r.statut} map={STATUT_ATTESTATION} /> },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select className="input w-auto" value={statut} onChange={(e) => setStatut(e.target.value)}>
          <option value="soumise">En attente</option>
          <option value="delivree">Délivrées</option>
          <option value="rejetee">Refusées</option>
          <option value="">Toutes</option>
        </select>
        <p className="text-sm text-slate-500">{rows.length} demande(s)</p>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} onRowClick={ouvrir} emptyLabel="Aucune demande d'attestation." />

      <SlideOver open={!!detail} onClose={() => setDetail(null)} title={detail ? `${TYPE_ATTESTATION[detail.type]} — ${detail.numero}` : ''} widthClass="max-w-2xl">
        {detail && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-2">
              <StatusBadge status={detail.statut} map={STATUT_ATTESTATION} />
              <span className="text-slate-500">demandée le {dateFr(detail.created_at)} par {detail.demandeur_nom || '—'}</span>
            </div>
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3">
              <div><dt className="text-xs text-slate-400">Employé</dt><dd className="text-slate-700">{detail.prenom} {detail.nom}{detail.matricule ? ` · ${detail.matricule}` : ''}</dd></div>
              <div><dt className="text-xs text-slate-400">Poste</dt><dd className="text-slate-700">{detail.poste || '—'}</dd></div>
              <div><dt className="text-xs text-slate-400">Embauché le</dt><dd className="text-slate-700">{dateFr(detail.date_embauche)}</dd></div>
              <div><dt className="text-xs text-slate-400">Contrat</dt><dd className="uppercase text-slate-700">{detail.type_contrat || '—'}</dd></div>
              {detail.motif && <div className="col-span-2"><dt className="text-xs text-slate-400">Motif de la demande</dt><dd className="text-slate-700">{detail.motif}</dd></div>}
            </dl>

            {detail.statut === 'soumise' && detail.apercu && (
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Texte qui sera délivré</p>
                <div className="space-y-2 rounded-lg border border-slate-200 p-3 font-serif text-slate-700">
                  {detail.apercu.map((p, i) => <p key={i}>{p}</p>)}
                </div>
                <p className="mt-1 text-xs text-slate-400">Rédigé à partir du dossier RH : corrigez le dossier de l'employé si une information est inexacte.</p>
              </div>
            )}

            {detail.statut === 'soumise' && canUpdate && (
              <>
                <div className="space-y-3 rounded-lg border border-emerald-200 p-3">
                  <p className="font-medium text-slate-700">Délivrer</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="label">Signataire</label>
                      <select className="input" value={delivrance.signataire_id} onChange={(e) => setDelivrance({ ...delivrance, signataire_id: e.target.value })}>
                        <option value="">— Choisir —</option>
                        {signataires.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="label">Titre</label>
                      <input className="input" placeholder="Le Directeur Général" value={delivrance.signataire_titre} onChange={(e) => setDelivrance({ ...delivrance, signataire_titre: e.target.value })} />
                    </div>
                    <div>
                      <label className="label">Fait à</label>
                      <input className="input" placeholder="Ouagadougou" value={delivrance.lieu} onChange={(e) => setDelivrance({ ...delivrance, lieu: e.target.value })} />
                    </div>
                  </div>
                  <button className="btn-primary" onClick={delivrer} disabled={occupe || !delivrance.signataire_id || delivrance.signataire_titre.trim().length < 2}>
                    <CheckCircle2 size={16} /> Délivrer l'attestation
                  </button>
                </div>
                <div className="space-y-2 rounded-lg border border-red-200 p-3">
                  <p className="font-medium text-slate-700">Refuser</p>
                  <textarea className="input" rows={2} placeholder="Motif communiqué à l'employé" value={motifRefus} onChange={(e) => setMotifRefus(e.target.value)} />
                  <button className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50" onClick={rejeter} disabled={occupe || motifRefus.trim().length < 3}>
                    <XCircle size={14} className="mr-1 inline" /> Refuser la demande
                  </button>
                </div>
              </>
            )}

            {detail.statut === 'delivree' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 p-3 text-emerald-800">
                <span>Délivrée le {dateFr(detail.traite_le)} par {detail.traite_par_nom} — signée par {detail.signataire_nom}{detail.signataire_titre ? `, ${detail.signataire_titre}` : ''}.</span>
                <button className="btn-ghost !py-1.5 text-xs" onClick={() => telecharger(detail)}><Download size={14} /> PDF</button>
              </div>
            )}
            {detail.statut === 'rejetee' && (
              <p className="rounded-lg bg-red-50 p-3 text-red-700">Refusée le {dateFr(detail.traite_le)} par {detail.traite_par_nom} : {detail.commentaire}</p>
            )}
          </div>
        )}
      </SlideOver>
    </div>
  );
}
