import { useState } from 'react';
import { ChevronDown, ChevronRight, History } from 'lucide-react';
import { post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import AttachmentsPanel from '../../components/AttachmentsPanel.jsx';

const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '—');

/**
 * Versions d'un document : « nouvelle version » fige l'état courant (dates,
 * fichiers) ; les versions précédentes restent consultables avec leurs
 * fichiers, en lecture seule.
 */
export default function VersionsDocument({ doc, onChange }) {
  const { can } = useAuth();
  const toast = useToast();
  const canUpdate = can('administrative', 'update');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ date_document: new Date().toISOString().slice(0, 10), date_expiration: '', commentaire: '' });
  const [deplie, setDeplie] = useState(null);

  const creer = async () => {
    if (!window.confirm(`Passer en version ${doc.version + 1} ? Les fichiers actuels seront rangés avec la version ${doc.version}.`)) return;
    try {
      await post(`/administrative/documents/${doc.id}/nouvelle-version`, form);
      toast.success(`Version ${doc.version + 1} créée — joignez maintenant le nouveau fichier`);
      setOpen(false);
      onChange();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <section className="card mt-6 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-400">
          <History size={16} /> Versions <span className="normal-case">· version actuelle : {doc.version}</span>
        </h2>
        {canUpdate && doc.statut !== 'archive' && !open && (
          <button className="btn-ghost !py-1.5 text-xs" onClick={() => setOpen(true)}>Nouvelle version</button>
        )}
      </div>

      {open && (
        <div className="mb-4 space-y-3 rounded-lg bg-slate-50 p-3">
          <p className="text-xs text-slate-500">
            Pour un document renouvelé ou modifié (contrat avenant, certificat renouvelé…). La version actuelle et ses fichiers
            restent consultables ci-dessous.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Date de la nouvelle version</label>
              <input type="date" className="input" value={form.date_document} onChange={(e) => setForm({ ...form, date_document: e.target.value })} />
            </div>
            <div>
              <label className="label">Nouvelle date d'expiration</label>
              <input type="date" className="input" value={form.date_expiration} onChange={(e) => setForm({ ...form, date_expiration: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Ce qui change</label>
            <input className="input" placeholder="Ex. Renouvellement annuel, avenant n°2…" value={form.commentaire} onChange={(e) => setForm({ ...form, commentaire: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <button className="btn-primary" onClick={creer}>Créer la version {doc.version + 1}</button>
            <button className="btn-ghost" onClick={() => setOpen(false)}>Annuler</button>
          </div>
        </div>
      )}

      {doc.versions.length === 0 ? (
        <p className="text-sm text-slate-400">Aucune version précédente.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {doc.versions.map((v) => (
            <li key={v.id} className="py-2">
              <button className="flex w-full items-center gap-2 text-left text-sm" onClick={() => setDeplie(deplie === v.id ? null : v.id)}>
                {deplie === v.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span className="font-medium text-slate-700">Version {v.version}</span>
                <span className="text-slate-500">
                  du {dateFr(v.date_document)}{v.date_expiration ? `, expirait le ${dateFr(v.date_expiration)}` : ''} · {v.nb_fichiers} fichier(s)
                </span>
              </button>
              <p className="ml-6 text-xs text-slate-400">
                Remplacée le {dateFr(v.remplacee_le)} par {v.remplacee_par_nom || '—'}{v.commentaire ? ` — ${v.commentaire}` : ''}
              </p>
              {deplie === v.id && (
                <div className="ml-6 mt-2">
                  <AttachmentsPanel moduleCode="administrative" entityType="document_version" entityId={v.id} canUpload={false} canDelete={false} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
