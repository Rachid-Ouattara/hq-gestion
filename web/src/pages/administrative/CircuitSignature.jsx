import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Circle, Hourglass, PenLine, ShieldCheck, Stamp, X, XCircle } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';

export const PARAPHEUR_STATUT = {
  en_cours: { label: 'En cours', className: 'bg-amber-100 text-amber-800' },
  signe: { label: 'Signé', className: 'bg-emerald-100 text-emerald-700' },
  rejete: { label: 'Refusé', className: 'bg-red-100 text-red-700' },
  annule: { label: 'Annulé', className: 'bg-slate-100 text-slate-500' },
};

const ETAPE = {
  a_venir: { label: 'À venir', Icon: Circle, className: 'text-slate-300' },
  en_attente: { label: 'En attente', Icon: Hourglass, className: 'text-amber-600' },
  approuve: { label: 'Fait', Icon: CheckCircle2, className: 'text-emerald-600' },
  rejete: { label: 'Refusé', Icon: XCircle, className: 'text-red-600' },
  annule: { label: 'Annulé', Icon: Circle, className: 'text-slate-300' },
};

const dateHeure = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');

/**
 * Parapheur d'un document (courrier sortant ou note de service) : état du
 * circuit de visas et de signature, décision de la personne attendue,
 * annulation, et lancement d'un nouveau circuit.
 *
 * `peutLancer` : le document est prêt à être soumis (lettre rédigée, note en
 * brouillon…) et l'utilisateur a le droit de le faire.
 */
export default function CircuitSignature({ entityType, entityId, peutLancer, raisonBlocage, onChange }) {
  const { user, can } = useAuth();
  const toast = useToast();
  const peutValider = can('administrative', 'validate');
  const peutGerer = can('administrative', 'update');
  const [data, setData] = useState(null);
  const [habilites, setHabilites] = useState([]);
  const [viseurs, setViseurs] = useState([]);
  const [ajout, setAjout] = useState('');
  const [signataire, setSignataire] = useState('');
  const [message, setMessage] = useState('');
  const [commentaire, setCommentaire] = useState('');
  const [motif, setMotif] = useState('');
  const [annulation, setAnnulation] = useState(false);
  const [enCours, setEnCours] = useState(false);

  const load = useCallback(() => {
    get(`/administrative/parapheur/entite/${entityType}/${entityId}`).then(setData).catch(() => setData({ circuit: null, anciens: [] }));
  }, [entityType, entityId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (peutGerer) get('/administrative/parapheur/habilites').then(setHabilites).catch(() => {});
  }, [peutGerer]);

  if (!data) return null;
  const c = data.circuit;
  const actif = c && ['en_cours', 'signe'].includes(c.statut);
  const etapeCourante = c?.statut === 'en_cours' ? c.etapes.find((e) => e.statut === 'en_attente') : null;
  const aMoi = etapeCourante && etapeCourante.user_id === user?.id;
  const peutAnnuler = c && ((c.statut === 'en_cours' && (peutGerer || peutValider)) || (c.statut === 'signe' && peutValider));

  const action = async (fn, succes) => {
    setEnCours(true);
    try {
      await fn();
      toast.success(succes);
      setCommentaire('');
      setMotif('');
      setAnnulation(false);
      load();
      onChange?.();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setEnCours(false);
    }
  };

  const lancer = () => action(
    () => post('/administrative/parapheur', { entity_type: entityType, entity_id: entityId, viseurs, signataire_id: signataire, message }),
    'Circuit de signature lancé'
  ).then(() => { setViseurs([]); setSignataire(''); setMessage(''); });

  const decider = (decision) => action(
    () => post(`/administrative/parapheur/${c.id}/decider`, { decision, commentaire }),
    decision === 'rejete' ? 'Refus enregistré' : etapeCourante.type === 'signature' ? 'Document signé' : 'Visa enregistré'
  );

  const nom = (id) => habilites.find((h) => h.id === id)?.full_name || '';
  const deplacer = (i, d) => setViseurs((v) => { const x = [...v]; [x[i], x[i + d]] = [x[i + d], x[i]]; return x; });

  return (
    <div className="space-y-4">
      {c && (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <Stamp size={16} className="text-slate-400" />
            <span className="font-medium text-slate-700">Parapheur</span>
            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${PARAPHEUR_STATUT[c.statut].className}`}>{PARAPHEUR_STATUT[c.statut].label}</span>
            <span className="text-xs text-slate-400">lancé par {c.initie_par_nom} le {dateHeure(c.created_at)}</span>
          </div>
          {c.message && <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">« {c.message} »</p>}

          <ol className="space-y-2">
            {c.etapes.map((e) => {
              const st = ETAPE[e.statut];
              return (
                <li key={e.id} className="flex items-start gap-3 text-sm">
                  <st.Icon size={18} className={`mt-0.5 shrink-0 ${st.className}`} aria-label={st.label} />
                  <div className="min-w-0">
                    <p className="text-slate-700">
                      <span className="font-medium">{e.type === 'signature' ? 'Signature' : 'Visa'}</span> — {e.user_nom}
                      <span className="ml-2 text-xs text-slate-400">
                        {e.statut === 'approuve' ? `${e.type === 'signature' ? 'signé' : 'visé'} le ${dateHeure(e.decide_le)}`
                          : e.statut === 'rejete' ? `refusé le ${dateHeure(e.decide_le)}`
                            : e.statut === 'en_attente' ? `en attente depuis le ${dateHeure(e.recu_le)}` : st.label.toLowerCase()}
                      </span>
                    </p>
                    {e.commentaire && <p className={`text-xs ${e.statut === 'rejete' ? 'text-red-600' : 'text-slate-500'}`}>{e.commentaire}</p>}
                  </div>
                </li>
              );
            })}
          </ol>

          {c.statut === 'signe' && (
            <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              <ShieldCheck size={16} /> Signé électroniquement le {dateHeure(c.termine_le)} — code de vérification <span className="font-mono font-semibold">{c.code_verification}</span>
            </p>
          )}
          {c.statut === 'annule' && (
            <p className="mt-3 text-sm text-slate-500">Annulé par {c.annule_par_nom} : {c.motif_annulation}</p>
          )}

          {aMoi && (
            <div className="mt-4 space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
              <p className="text-sm font-medium text-slate-700">
                {etapeCourante.type === 'signature' ? 'Ce document attend votre signature.' : 'Ce document attend votre visa.'}
              </p>
              <textarea className="input" rows={2} placeholder="Commentaire (obligatoire en cas de refus)" value={commentaire} onChange={(e) => setCommentaire(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <button className="btn bg-emerald-600 text-white hover:bg-emerald-700" disabled={enCours} onClick={() => decider('approuve')}>
                  {etapeCourante.type === 'signature' ? <><PenLine size={16} /> Signer</> : <><CheckCircle2 size={16} /> Viser</>}
                </button>
                <button className="btn-ghost" disabled={enCours || commentaire.trim().length < 3} onClick={() => decider('rejete')}>
                  <XCircle size={16} /> Refuser
                </button>
              </div>
            </div>
          )}

          {peutAnnuler && (
            annulation ? (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <div className="min-w-[16rem] flex-1">
                  <label className="label">Motif de l’annulation</label>
                  <input className="input" value={motif} onChange={(e) => setMotif(e.target.value)} />
                </div>
                <button className="btn-ghost text-red-600" disabled={enCours || motif.trim().length < 3}
                  onClick={() => action(() => post(`/administrative/parapheur/${c.id}/annuler`, { motif }), c.statut === 'signe' ? 'Signature annulée' : 'Circuit annulé')}>
                  Confirmer l’annulation
                </button>
                <button className="btn-ghost" onClick={() => setAnnulation(false)}>Retour</button>
              </div>
            ) : (
              <button className="mt-3 text-xs font-medium text-slate-500 hover:text-red-600 hover:underline" onClick={() => setAnnulation(true)}>
                {c.statut === 'signe' ? 'Annuler la signature (pour corriger le document)' : 'Annuler le circuit'}
              </button>
            )
          )}
        </div>
      )}

      {!actif && peutGerer && (
        peutLancer ? (
          <div className={`space-y-3 ${c ? 'border-t border-slate-100 pt-4' : ''}`}>
            <p className="text-sm font-medium text-slate-700">{c ? 'Relancer un circuit de signature' : 'Faire signer au parapheur'}</p>
            <div>
              <label className="label">Visas préalables (dans l’ordre, facultatif)</label>
              {viseurs.length > 0 && (
                <ol className="mb-2 space-y-1">
                  {viseurs.map((id, i) => (
                    <li key={id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm">
                      <span className="w-5 text-xs text-slate-400">{i + 1}.</span>
                      <span className="flex-1">{nom(id)}</span>
                      <button aria-label="Monter" disabled={i === 0} onClick={() => deplacer(i, -1)} className="text-slate-400 disabled:opacity-30"><ArrowUp size={14} /></button>
                      <button aria-label="Descendre" disabled={i === viseurs.length - 1} onClick={() => deplacer(i, 1)} className="text-slate-400 disabled:opacity-30"><ArrowDown size={14} /></button>
                      <button aria-label="Retirer" onClick={() => setViseurs((v) => v.filter((x) => x !== id))} className="text-slate-400 hover:text-red-600"><X size={14} /></button>
                    </li>
                  ))}
                </ol>
              )}
              <div className="flex gap-2">
                <select className="input" value={ajout} onChange={(e) => setAjout(e.target.value)} aria-label="Ajouter un viseur">
                  <option value="">Ajouter un viseur…</option>
                  {habilites.filter((h) => !viseurs.includes(h.id) && h.id !== signataire).map((h) => <option key={h.id} value={h.id}>{h.full_name}</option>)}
                </select>
                <button className="btn-ghost" disabled={!ajout} onClick={() => { setViseurs((v) => [...v, ajout]); setAjout(''); }}>Ajouter</button>
              </div>
            </div>
            <div>
              <label className="label">Signataire</label>
              <select className="input" aria-label="Signataire du circuit" value={signataire} onChange={(e) => setSignataire(e.target.value)}>
                <option value="">Choisir…</option>
                {habilites.filter((h) => h.can_validate && !viseurs.includes(h.id)).map((h) => <option key={h.id} value={h.id}>{h.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Message pour le circuit (facultatif)</label>
              <input className="input" value={message} onChange={(e) => setMessage(e.target.value)} />
            </div>
            <button className="btn-primary" disabled={!signataire || enCours} onClick={lancer}><Stamp size={16} /> Lancer le circuit</button>
          </div>
        ) : (
          raisonBlocage && !c && <p className="text-sm text-slate-400">{raisonBlocage}</p>
        )
      )}

      {data.anciens.length > 0 && (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">Circuits précédents ({data.anciens.length})</summary>
          <ul className="mt-2 space-y-1">
            {data.anciens.map((a) => (
              <li key={a.id}>{dateHeure(a.created_at)} — {PARAPHEUR_STATUT[a.statut].label}{a.motif_annulation ? ` : ${a.motif_annulation}` : ''}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
