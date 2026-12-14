import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FolderPlus } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import AttachmentsPanel from '../../components/AttachmentsPanel.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import ConservationPrets from './ConservationPrets.jsx';
import { ARCHIVE_STATUT } from './statusMaps.js';

const EMPTY_SOUS_DOSSIER = { code: '', libelle: '', type_support: 'physique', emplacement: '', observations: '' };

export default function ArchiveDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const [archive, setArchive] = useState(null);
  const [error, setError] = useState('');
  const [contenu, setContenu] = useState(null);
  const [sousDossierOpen, setSousDossierOpen] = useState(false);
  const [sousDossierForm, setSousDossierForm] = useState(EMPTY_SOUS_DOSSIER);
  const [submittingSousDossier, setSubmittingSousDossier] = useState(false);

  const canUpdate = can('administrative', 'update');

  const load = useCallback(() => {
    get(`/administrative/archives/${id}`).then(setArchive).catch((e) => setError(e.message));
    get(`/administrative/archives/${id}/contenu`).then(setContenu).catch(() => {});
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const creerSousDossier = async () => {
    if (submittingSousDossier) return;
    setSubmittingSousDossier(true);
    try {
      await post('/administrative/archives', { ...sousDossierForm, parent_id: id });
      setSousDossierForm(EMPTY_SOUS_DOSSIER);
      setSousDossierOpen(false);
      toast.success('Sous-dossier créé');
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSubmittingSousDossier(false);
    }
  };

  const cloturer = async () => {
    if (!window.confirm(`Clôturer le dossier ${archive.code} ?`)) return;
    try {
      await post(`/administrative/archives/${id}/cloturer`, {});
      toast.success('Mis à jour');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!archive) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  return (
    <div>
      <button onClick={() => navigate('/modules/administrative/archives')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue">
        <ArrowLeft size={16} /> Retour aux archives
      </button>

      {contenu?.ancestors?.length > 0 && (
        <p className="mb-3 flex flex-wrap items-center gap-1 text-xs text-slate-400">
          {contenu.ancestors.map((a) => (
            <span key={a.id}>
              <button className="hover:text-hq-blue hover:underline" onClick={() => navigate(`/modules/administrative/archives/${a.id}`)}>
                {a.libelle}
              </button>
              {' / '}
            </span>
          ))}
          <span className="text-slate-600">{archive.libelle}</span>
        </p>
      )}

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-hq-blue">{archive.libelle}</h1>
            <StatusBadge status={archive.statut} map={ARCHIVE_STATUT} />
          </div>
          <p className="text-sm text-slate-500">
            {archive.code} · {archive.type_support === 'physique' ? 'Support physique' : 'Support numérique'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canUpdate && (
            <button className="btn-ghost" onClick={() => setSousDossierOpen(true)}>
              <FolderPlus size={16} /> Nouveau sous-dossier
            </button>
          )}
          {archive.statut === 'ouvert' && canUpdate && (
            <button className="btn-ghost" onClick={cloturer}>Clôturer</button>
          )}
        </div>
      </header>

      <section className="card mb-6 p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Informations</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-slate-400">Emplacement</dt><dd className="text-slate-700">{archive.emplacement || '—'}</dd></div>
          <div><dt className="text-slate-400">Responsable</dt><dd className="text-slate-700">{archive.responsable_nom || '—'}</dd></div>
          <div><dt className="text-slate-400">Client</dt><dd className="text-slate-700">{archive.client_nom || '—'}</dd></div>
          <div><dt className="text-slate-400">Dossier parent</dt><dd className="text-slate-700">{archive.parent_libelle || '— (racine)'}</dd></div>
          <div><dt className="text-slate-400">Ouvert le</dt><dd className="text-slate-700">{new Date(archive.date_ouverture).toLocaleDateString('fr-FR')}</dd></div>
          {archive.date_cloture && (
            <div><dt className="text-slate-400">Clos le</dt><dd className="text-slate-700">{new Date(archive.date_cloture).toLocaleDateString('fr-FR')}</dd></div>
          )}
        </dl>
        {archive.observations && <p className="mt-3 text-sm text-slate-600">{archive.observations}</p>}
      </section>

      <ConservationPrets archive={archive} onChange={load} />

      {contenu?.sous_dossiers?.length > 0 && (
        <section className="card mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Sous-dossiers</h2>
          <ul className="divide-y divide-slate-100">
            {contenu.sous_dossiers.map((sd) => (
              <li key={sd.id}>
                <button
                  className="flex w-full items-center justify-between py-2 text-left text-sm hover:text-hq-blue"
                  onClick={() => navigate(`/modules/administrative/archives/${sd.id}`)}
                >
                  <span>{sd.code} — {sd.libelle}</span>
                  <StatusBadge status={sd.statut} map={ARCHIVE_STATUT} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {contenu?.documents?.length > 0 && (
        <section className="card mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Documents classés ici</h2>
          <ul className="divide-y divide-slate-100">
            {contenu.documents.map((d) => (
              <li key={d.id}>
                <button
                  className="w-full py-2 text-left text-sm hover:text-hq-blue"
                  onClick={() => navigate(`/modules/administrative/documents/${d.id}`)}
                >
                  {d.numero} — {d.titre}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {contenu?.courriers?.length > 0 && (
        <section className="card mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Courriers classés ici</h2>
          <ul className="divide-y divide-slate-100">
            {contenu.courriers.map((c) => (
              <li key={c.id}>
                <button
                  className="w-full py-2 text-left text-sm hover:text-hq-blue"
                  onClick={() => navigate(`/modules/administrative/courrier/${c.id}`)}
                >
                  {c.numero} — {c.objet}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AttachmentsPanel moduleCode="administrative" entityType="archive" entityId={id} canDelete />

      <SlideOver open={sousDossierOpen} onClose={() => setSousDossierOpen(false)} title={`Nouveau sous-dossier dans « ${archive.libelle} »`}>
        <div className="space-y-3">
          <div>
            <label className="label">Code</label>
            <input className="input" value={sousDossierForm.code} onChange={(e) => setSousDossierForm({ ...sousDossierForm, code: e.target.value })} placeholder="Ex. ARC-RH-2026-A" />
          </div>
          <div>
            <label className="label">Libellé</label>
            <input className="input" value={sousDossierForm.libelle} onChange={(e) => setSousDossierForm({ ...sousDossierForm, libelle: e.target.value })} />
          </div>
          <div>
            <label className="label">Support</label>
            <select className="input" value={sousDossierForm.type_support} onChange={(e) => setSousDossierForm({ ...sousDossierForm, type_support: e.target.value })}>
              <option value="physique">Physique</option>
              <option value="numerique">Numérique</option>
            </select>
          </div>
          <div>
            <label className="label">Emplacement</label>
            <input className="input" placeholder="Ex. Armoire 3, Étagère B" value={sousDossierForm.emplacement} onChange={(e) => setSousDossierForm({ ...sousDossierForm, emplacement: e.target.value })} />
          </div>
          <div>
            <label className="label">Observations</label>
            <textarea className="input" rows={2} value={sousDossierForm.observations} onChange={(e) => setSousDossierForm({ ...sousDossierForm, observations: e.target.value })} />
          </div>
          <button
            className="btn-primary w-full"
            onClick={creerSousDossier}
            disabled={!sousDossierForm.code.trim() || !sousDossierForm.libelle.trim() || submittingSousDossier}
          >
            {submittingSousDossier ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
