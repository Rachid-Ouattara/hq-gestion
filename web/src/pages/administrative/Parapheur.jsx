import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, PenLine, ShieldAlert, ShieldCheck, Stamp } from 'lucide-react';
import { get } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { PARAPHEUR_STATUT } from './CircuitSignature.jsx';

const lien = (r) => `/modules/administrative/${r.entity_type === 'courrier' ? 'courrier' : 'notes'}/${r.entity_id}`;
const TYPE = { courrier: 'Courrier', note: 'Note de service' };
const dateHeure = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');

/** Parapheur : documents à viser ou signer, suivi des circuits, vérification d'un code. */
export default function Parapheur() {
  const { can } = useAuth();
  const suivi = can('administrative', 'update') || can('administrative', 'validate');
  const [aTraiter, setATraiter] = useState(null);
  const [circuits, setCircuits] = useState([]);
  const [statut, setStatut] = useState('en_cours');
  const [code, setCode] = useState('');
  const [verif, setVerif] = useState(null);

  useEffect(() => { get('/administrative/parapheur/a-traiter').then(setATraiter).catch(() => setATraiter([])); }, []);
  useEffect(() => {
    if (suivi) get(`/administrative/parapheur${statut ? `?statut=${statut}` : ''}`).then(setCircuits).catch(() => {});
  }, [suivi, statut]);

  const verifier = async (e) => {
    e.preventDefault();
    try {
      setVerif(await get(`/administrative/parapheur/verifier/${encodeURIComponent(code.trim())}`));
    } catch (err) {
      setVerif({ erreur: err.message });
    }
  };

  return (
    <div className="space-y-6">
      <section className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-400">
          <PenLine size={16} /> À viser ou signer
        </h2>
        {aTraiter === null ? (
          <p className="text-sm text-slate-400">Chargement…</p>
        ) : aTraiter.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-slate-500"><CheckCircle2 size={16} className="text-emerald-600" /> Rien en attente : votre parapheur est vide.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {aTraiter.map((r) => (
              <li key={r.etape_id}>
                <Link to={lien(r)} className="flex flex-wrap items-center gap-3 py-3 text-sm hover:bg-slate-50">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.etape_type === 'signature' ? 'bg-hq-blue/10 text-hq-blue' : 'bg-slate-100 text-slate-600'}`}>
                    {r.etape_type === 'signature' ? 'À signer' : 'À viser'}
                  </span>
                  <span className="font-mono text-xs text-slate-400">{r.numero}</span>
                  <span className="flex-1 font-medium text-slate-700">{r.objet}</span>
                  <span className="text-xs text-slate-400">{TYPE[r.entity_type]} · de {r.initie_par_nom} · reçu le {dateHeure(r.recu_le)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {suivi && (
        <section className="card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-400"><Stamp size={16} /> Suivi des circuits</h2>
            <select className="input w-auto" value={statut} onChange={(e) => setStatut(e.target.value)} aria-label="Filtrer par statut">
              <option value="">Tous</option>
              {Object.entries(PARAPHEUR_STATUT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          {circuits.length === 0 ? (
            <p className="text-sm text-slate-400">Aucun circuit.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-400">
                  <tr><th className="py-2 pr-3">Document</th><th className="pr-3">Objet</th><th className="pr-3">Statut</th><th className="pr-3">Chez</th><th>Lancé</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {circuits.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3"><Link className="font-mono text-xs text-hq-blue hover:underline" to={lien(r)}>{r.numero}</Link><span className="block text-xs text-slate-400">{TYPE[r.entity_type]}</span></td>
                      <td className="pr-3 text-slate-700">{r.objet}</td>
                      <td className="pr-3"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${PARAPHEUR_STATUT[r.statut].className}`}>{PARAPHEUR_STATUT[r.statut].label}</span></td>
                      <td className="pr-3 text-slate-500">{r.etape_courante_nom || '—'}</td>
                      <td className="text-xs text-slate-400">{dateHeure(r.created_at)}<br />{r.initie_par_nom}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-400"><ShieldCheck size={16} /> Vérifier un document signé</h2>
        <form onSubmit={verifier} className="flex flex-wrap gap-2">
          <input className="input max-w-xs font-mono uppercase" placeholder="XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Code de vérification" />
          <button className="btn-primary" disabled={code.trim().length < 6}>Vérifier</button>
        </form>
        {verif && (
          <div className="mt-3 text-sm">
            {verif.erreur ? <p className="text-red-600">{verif.erreur}</p>
              : !verif.trouve ? <p className="flex items-center gap-1.5 text-red-700"><ShieldAlert size={16} /> Aucun document signé ne porte ce code.</p>
                : verif.valide && verif.integre ? (
                  <div className="rounded-lg bg-emerald-50 p-3 text-emerald-800">
                    <p className="flex items-center gap-1.5 font-medium"><ShieldCheck size={16} /> Signature valide</p>
                    <p className="mt-1">{TYPE[verif.entity_type]} {verif.numero} — « {verif.objet} »</p>
                    <p>Signé par {verif.signataire} le {dateHeure(verif.signe_le)}{verif.visas.length ? ` · visas : ${verif.visas.map((v) => v.nom).join(', ')}` : ''}</p>
                  </div>
                ) : (
                  <div className="rounded-lg bg-red-50 p-3 text-red-700">
                    <p className="flex items-center gap-1.5 font-medium"><ShieldAlert size={16} /> {verif.valide ? 'Le contenu a été modifié depuis la signature' : 'Signature annulée'}</p>
                    <p className="mt-1">{TYPE[verif.entity_type]} {verif.numero}{verif.motif_annulation ? ` — annulée par ${verif.annule_par_nom} : ${verif.motif_annulation}` : ''}</p>
                  </div>
                )}
          </div>
        )}
      </section>
    </div>
  );
}
