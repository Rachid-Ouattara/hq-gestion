import { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, BookMarked, Save, ShieldAlert } from 'lucide-react';
import { get, patch, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import { SORT_FINAL } from './statusMaps.js';

const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '—');
const dans = (jours) => { const d = new Date(); d.setDate(d.getDate() + jours); return d.toISOString().slice(0, 10); };

/**
 * Fiche d'un dossier d'archive : durée de conservation et sort final
 * (exécuté par la Direction à échéance), et prêts des dossiers physiques.
 */
export default function ConservationPrets({ archive, onChange }) {
  const { can } = useAuth();
  const toast = useToast();
  const canUpdate = can('administrative', 'update');
  const canValidate = can('administrative', 'validate');
  const [conservation, setConservation] = useState({ duree: archive.duree_conservation_ans ?? '', sort: archive.sort_final || '' });
  const [prets, setPrets] = useState([]);
  const [personnes, setPersonnes] = useState([]);
  const [pret, setPret] = useState({ emprunteur_id: '', motif: '', date_retour_prevue: dans(14) });
  const [pv, setPv] = useState('');

  const physique = archive.type_support === 'physique';
  const termine = ['detruit', 'verse'].includes(archive.statut);
  const loadPrets = useCallback(() => {
    if (physique) get(`/administrative/archives/${archive.id}/prets`).then(setPrets).catch(() => {});
  }, [archive.id, physique]);
  useEffect(() => { loadPrets(); }, [loadPrets]);
  useEffect(() => {
    if (canUpdate && physique) get('/administrative/agenda/participants-disponibles').then(setPersonnes).catch(() => {});
  }, [canUpdate, physique]);
  useEffect(() => { setConservation({ duree: archive.duree_conservation_ans ?? '', sort: archive.sort_final || '' }); }, [archive]);

  const action = async (fn, succes) => {
    try {
      await fn();
      toast.success(succes);
      onChange();
      loadPrets();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const modifie = String(conservation.duree) !== String(archive.duree_conservation_ans ?? '') || conservation.sort !== (archive.sort_final || '');
  const pretEnCours = prets.find((p) => !p.date_retour);

  return (
    <section className="card mb-6 p-5">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Conservation{physique ? ' & prêts' : ''}</h2>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label">Durée (années après clôture)</label>
          <input type="number" min="0" max="100" className="input" disabled={!canUpdate || termine}
            value={conservation.duree} onChange={(e) => setConservation({ ...conservation, duree: e.target.value })} />
        </div>
        <div>
          <label className="label">Sort final</label>
          <select className="input" disabled={!canUpdate || termine} value={conservation.sort} onChange={(e) => setConservation({ ...conservation, sort: e.target.value })}>
            <option value="">— À définir —</option>
            {Object.entries(SORT_FINAL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </div>
        <div>
          <p className="label">Fin de conservation</p>
          <p className="py-2 text-sm text-slate-700">
            {archive.date_fin_conservation ? dateFr(archive.date_fin_conservation) : archive.statut === 'ouvert' ? 'À la clôture + durée' : '—'}
            {archive.dua_echue && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">Échue</span>}
          </p>
        </div>
      </div>
      {canUpdate && !termine && modifie && (
        <button className="btn-ghost mt-2 !py-1.5 text-xs" onClick={() => action(
          () => patch(`/administrative/archives/${archive.id}`, { duree_conservation_ans: conservation.duree === '' ? null : Number(conservation.duree), sort_final: conservation.sort || null }),
          'Conservation enregistrée'
        )}>
          <Save size={14} /> Enregistrer
        </button>
      )}

      {termine && (
        <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          {archive.statut === 'detruit' ? 'Dossier détruit' : 'Dossier versé aux archives historiques'} le {dateFr(archive.sort_execute_le)}
          {archive.sort_pv_reference ? ` — procès-verbal ${archive.sort_pv_reference}` : ''}.
        </p>
      )}

      {archive.dua_echue && ['destruction', 'versement'].includes(archive.sort_final) && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <p className="flex items-center gap-2 text-sm font-medium text-amber-800">
            <ShieldAlert size={16} /> Durée de conservation échue : {archive.sort_final === 'destruction' ? 'dossier à détruire' : 'dossier à verser aux archives historiques'}.
          </p>
          {canValidate ? (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <div className="min-w-[14rem] flex-1">
                <label className="label">Référence du procès-verbal</label>
                <input className="input" placeholder="Ex. PV-ELIM-2026-03" value={pv} onChange={(e) => setPv(e.target.value)} />
              </div>
              <button
                className="btn-primary"
                disabled={pv.trim().length < 2}
                onClick={() => window.confirm(`Confirmer ${archive.sort_final === 'destruction' ? 'la destruction' : 'le versement'} du dossier ${archive.code} ?`)
                  && action(() => post(`/administrative/archives/${archive.id}/sort-final`, { pv_reference: pv }), 'Sort final enregistré')}
              >
                Exécuter le sort final
              </button>
            </div>
          ) : (
            <p className="mt-1 text-xs text-amber-700">L'exécution est réservée à la Direction.</p>
          )}
        </div>
      )}

      {physique && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700"><BookMarked size={16} /> Prêts du dossier</p>
          {pretEnCours ? (
            <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 text-sm ${pretEnCours.en_retard ? 'bg-red-50 text-red-700' : 'bg-hq-blue-light/60 text-slate-700'}`}>
              <span>
                Emprunté par <strong>{pretEnCours.emprunteur_nom}</strong> le {dateFr(pretEnCours.date_pret)}, retour prévu le {dateFr(pretEnCours.date_retour_prevue)}
                {pretEnCours.en_retard ? ' — en retard' : ''}{pretEnCours.motif ? ` (${pretEnCours.motif})` : ''}
              </span>
              {canUpdate && (
                <button className="btn-ghost !py-1.5 text-xs" onClick={() => action(() => post(`/administrative/archives/${archive.id}/retour`, {}), 'Retour enregistré')}>
                  <ArrowDownToLine size={14} /> Enregistrer le retour
                </button>
              )}
            </div>
          ) : (
            canUpdate && !termine && (
              <div className="mb-3 grid gap-2 sm:grid-cols-[12rem_1fr_9rem_auto] sm:items-end">
                <div>
                  <label className="label">Emprunteur</label>
                  <select className="input" value={pret.emprunteur_id} onChange={(e) => setPret({ ...pret, emprunteur_id: e.target.value })}>
                    <option value="">— Choisir —</option>
                    {personnes.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Motif</label>
                  <input className="input" placeholder="Ex. Audit comptable" value={pret.motif} onChange={(e) => setPret({ ...pret, motif: e.target.value })} />
                </div>
                <div>
                  <label className="label">Retour prévu</label>
                  <input type="date" className="input" value={pret.date_retour_prevue} onChange={(e) => setPret({ ...pret, date_retour_prevue: e.target.value })} />
                </div>
                <button className="btn-primary" disabled={!pret.emprunteur_id}
                  onClick={() => action(() => post(`/administrative/archives/${archive.id}/preter`, pret), 'Prêt enregistré')}>
                  Prêter
                </button>
              </div>
            )
          )}
          {prets.filter((p) => p.date_retour).length > 0 && (
            <ul className="space-y-1 text-xs text-slate-500">
              {prets.filter((p) => p.date_retour).map((p) => (
                <li key={p.id}>
                  {p.emprunteur_nom} — du {dateFr(p.date_pret)} au {dateFr(p.date_retour)}{p.motif ? ` (${p.motif})` : ''}
                </li>
              ))}
            </ul>
          )}
          {prets.length === 0 && !canUpdate && <p className="text-sm text-slate-400">Aucun prêt.</p>}
        </div>
      )}
    </section>
  );
}
