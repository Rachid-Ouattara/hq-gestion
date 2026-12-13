import { useEffect, useState } from 'react';
import { CheckCircle2, CornerDownRight, Eye, Hourglass, Send, Users } from 'lucide-react';
import { get, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import SlideOver from '../../components/SlideOver.jsx';

export const CONSIGNE_LABEL = {
  suite_a_donner: 'Pour suite à donner',
  avis: 'Pour avis',
  signature: 'Pour signature',
  information: 'Pour information',
  classement: 'Pour classement',
};

const STATUT = {
  en_attente: { label: 'En attente', Icon: Hourglass, className: 'text-slate-500' },
  vue: { label: 'Vue', Icon: Eye, className: 'text-hq-blue' },
  traitee: { label: 'Traitée', Icon: CheckCircle2, className: 'text-emerald-700' },
};

const dateCourte = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '');
const dateHeure = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');

const VIDE = { principal: '', copies: [], consigne: 'suite_a_donner', consigne_copies: 'information', instructions: '', echeance: '' };

/** Encodage d'une cible dans un <select> : « u:<id> » (personne) ou « s:<id> » (service). */
const versCible = (v) => (v.startsWith('s:') ? { entite_id: v.slice(2) } : { user_id: v.slice(2) });

/**
 * Circuit d'attribution d'un courrier : historique des attributions (qui,
 * à qui, quelle consigne, où on en est, compte rendu), formulaire
 * d'attribution pour la Direction / le secrétariat, et traitement par le
 * destinataire.
 */
export default function CircuitImputation({ courrier, onChange }) {
  const { user, can } = useAuth();
  const toast = useToast();
  const peutAttribuer = can('administrative', 'validate') || can('administrative', 'update');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(VIDE);
  const [options, setOptions] = useState({ personnes: [], services: [] });
  const [envoi, setEnvoi] = useState(false);
  const [compteRendu, setCompteRendu] = useState({});

  useEffect(() => {
    if (open) get('/administrative/courrier/imputation/options').then(setOptions).catch(() => {});
  }, [open]);

  const imputations = courrier.imputations || [];
  const aTraiter = imputations.filter((i) => i.a_user_id === user?.id && i.statut !== 'traitee');

  const attribuer = async () => {
    setEnvoi(true);
    try {
      await post(`/administrative/courrier/${courrier.id}/imputations`, {
        principal: form.principal ? versCible(form.principal) : null,
        copies: form.copies.map(versCible),
        consigne: form.consigne,
        consigne_copies: form.consigne_copies,
        instructions: form.instructions,
        echeance: form.echeance || null,
      });
      toast.success('Courrier attribué');
      setForm(VIDE);
      setOpen(false);
      onChange();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setEnvoi(false);
    }
  };

  const traiter = async (imputationId) => {
    try {
      await post(`/administrative/courrier/imputations/${imputationId}/traiter`, { compte_rendu: compteRendu[imputationId] || '' });
      toast.success('Attribution traitée');
      onChange();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const basculerCopie = (v) =>
    setForm({ ...form, copies: form.copies.includes(v) ? form.copies.filter((x) => x !== v) : [...form.copies, v] });

  const optionsCibles = (
    <>
      <optgroup label="Services (leur responsable)">
        {options.services.map((s) => (
          <option key={s.id} value={`s:${s.id}`} disabled={!s.responsable_user_id}>
            {s.nom}{s.responsable_nom ? ` — ${s.responsable_nom}` : ' — sans responsable'}
          </option>
        ))}
      </optgroup>
      <optgroup label="Personnes">
        {options.personnes.map((p) => <option key={p.id} value={`u:${p.id}`}>{p.full_name}</option>)}
      </optgroup>
    </>
  );

  return (
    <section className="card mb-6 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Circuit d'attribution</h2>
        {peutAttribuer && (
          <button className="btn-ghost !py-1.5 text-xs" onClick={() => setOpen(true)}>
            <Send size={14} /> Attribuer
          </button>
        )}
      </div>

      {aTraiter.map((i) => (
        <div key={i.id} className="mb-4 rounded-lg border border-hq-orange/40 bg-hq-orange/5 p-3">
          <p className="text-sm font-medium text-slate-800">
            {CONSIGNE_LABEL[i.consigne]} — attribué par {i.de_nom || '—'}
            {i.echeance && <span className="text-slate-500"> · échéance le {dateCourte(i.echeance)}</span>}
          </p>
          {i.instructions && <p className="mt-1 text-sm text-slate-600">« {i.instructions} »</p>}
          <textarea
            className="input mt-2"
            rows={2}
            placeholder={i.role === 'copie' ? 'Pris connaissance — remarque éventuelle…' : 'Compte rendu : ce qui a été fait, réponse apportée…'}
            value={compteRendu[i.id] || ''}
            onChange={(e) => setCompteRendu({ ...compteRendu, [i.id]: e.target.value })}
          />
          <button className="btn-primary mt-2" onClick={() => traiter(i.id)} disabled={(compteRendu[i.id] || '').trim().length < 3}>
            <CheckCircle2 size={16} /> {i.role === 'copie' ? 'Marquer comme lu' : 'Marquer traité'}
          </button>
        </div>
      ))}

      {imputations.length === 0 ? (
        <p className="text-sm text-slate-400">Ce courrier n'a encore été attribué à personne.</p>
      ) : (
        <ol className="space-y-3 border-l border-slate-200 pl-4">
          {imputations.map((i) => {
            const s = STATUT[i.statut];
            return (
              <li key={i.id} className="relative text-sm">
                <span className={`absolute -left-[21px] top-1 grid h-3 w-3 place-items-center rounded-full ${i.statut === 'traitee' ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-slate-800">{i.a_nom}</span>
                  {i.a_entite_nom && <span className="text-xs text-slate-500">({i.a_entite_nom})</span>}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${i.role === 'principal' ? 'bg-hq-blue-light text-hq-blue' : 'bg-slate-100 text-slate-500'}`}>
                    {i.role === 'principal' ? 'Responsable' : 'Copie'}
                  </span>
                  <span className="text-xs text-slate-600">{CONSIGNE_LABEL[i.consigne]}</span>
                  <span className={`inline-flex items-center gap-1 text-xs ${s.className}`}>
                    <s.Icon size={12} /> {s.label}
                    {i.statut === 'vue' && i.vue_le && ` le ${dateHeure(i.vue_le)}`}
                    {i.statut === 'traitee' && ` le ${dateHeure(i.traitee_le)}`}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Par {i.de_nom || '—'} le {dateHeure(i.created_at)}{i.echeance ? ` · échéance le ${dateCourte(i.echeance)}` : ''}
                </p>
                {i.instructions && <p className="mt-0.5 text-slate-600">« {i.instructions} »</p>}
                {i.compte_rendu && (
                  <p className="mt-1 flex gap-1.5 rounded-md bg-emerald-50 px-2 py-1.5 text-emerald-800">
                    <CornerDownRight size={14} className="mt-0.5 shrink-0" /> {i.compte_rendu}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <SlideOver open={open} onClose={() => setOpen(false)} title={`Attribuer le courrier ${courrier.numero}`}>
        <div className="space-y-4">
          <div>
            <label className="label">Responsable principal</label>
            <select className="input" value={form.principal} onChange={(e) => setForm({ ...form, principal: e.target.value })}>
              <option value="">— Aucun (copies seulement) —</option>
              {optionsCibles}
            </select>
            <p className="mt-1 text-xs text-slate-400">Il devient la personne assignée du courrier et reçoit les relances d'échéance.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Consigne</label>
              <select className="input" value={form.consigne} onChange={(e) => setForm({ ...form, consigne: e.target.value })}>
                {Object.entries(CONSIGNE_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Échéance</label>
              <input type="date" className="input" value={form.echeance} onChange={(e) => setForm({ ...form, echeance: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Instructions</label>
            <textarea className="input" rows={3} placeholder="Ex. Préparer une réponse pour signature avant vendredi." value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
          </div>
          <div>
            <label className="label flex items-center gap-1.5"><Users size={14} /> Copies</label>
            <div className="max-h-48 space-y-0.5 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {options.services.filter((s) => s.responsable_user_id).map((s) => (
                <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
                  <input type="checkbox" checked={form.copies.includes(`s:${s.id}`)} onChange={() => basculerCopie(`s:${s.id}`)} />
                  {s.nom} <span className="text-xs text-slate-400">— {s.responsable_nom}</span>
                </label>
              ))}
              {options.personnes.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
                  <input type="checkbox" checked={form.copies.includes(`u:${p.id}`)} onChange={() => basculerCopie(`u:${p.id}`)} />
                  {p.full_name}
                </label>
              ))}
            </div>
          </div>
          {form.copies.length > 0 && (
            <div>
              <label className="label">Consigne pour les copies</label>
              <select className="input" value={form.consigne_copies} onChange={(e) => setForm({ ...form, consigne_copies: e.target.value })}>
                {Object.entries(CONSIGNE_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </div>
          )}
          <button className="btn-primary w-full" onClick={attribuer} disabled={envoi || (!form.principal && form.copies.length === 0)}>
            <Send size={16} /> {envoi ? 'Envoi…' : 'Attribuer et notifier'}
          </button>
        </div>
      </SlideOver>
    </section>
  );
}
