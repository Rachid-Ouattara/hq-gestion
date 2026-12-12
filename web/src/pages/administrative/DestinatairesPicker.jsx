import { useEffect, useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { get } from '../../lib/api.js';

export const CIBLES_VIDES = { users: [], services: [], roles: [] };

/**
 * Choix des destinataires d'une note de service : tout le personnel, ou une
 * sélection de services (sous-services compris), de rôles et de personnes.
 * Valeur : { tout_le_personnel: bool, cibles: { users, services, roles } }.
 */
export default function DestinatairesPicker({ value, onChange }) {
  const [options, setOptions] = useState({ utilisateurs: [], services: [], roles: [] });
  const [filtre, setFiltre] = useState('');

  useEffect(() => {
    get('/administrative/notes/destinataires-options').then(setOptions).catch(() => {});
  }, []);

  const { tout_le_personnel: tous, cibles } = value;
  const basculer = (cle, id) => {
    const liste = cibles[cle].includes(id) ? cibles[cle].filter((x) => x !== id) : [...cibles[cle], id];
    onChange({ ...value, cibles: { ...cibles, [cle]: liste } });
  };

  const personnes = useMemo(() => {
    const f = filtre.trim().toLowerCase();
    return f ? options.utilisateurs.filter((u) => u.full_name.toLowerCase().includes(f)) : options.utilisateurs;
  }, [filtre, options.utilisateurs]);

  const nbChoix = cibles.users.length + cibles.services.length + cibles.roles.length;
  const puce = (actif) =>
    `rounded-full border px-2.5 py-1 text-xs transition-colors ${
      actif ? 'border-hq-blue bg-hq-blue text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
    }`;

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      <div className="flex gap-4 text-sm">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" checked={tous} onChange={() => onChange({ ...value, tout_le_personnel: true })} />
          Tout le personnel
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" checked={!tous} onChange={() => onChange({ ...value, tout_le_personnel: false })} />
          Sélection {nbChoix > 0 && <span className="text-xs text-slate-400">({nbChoix})</span>}
        </label>
      </div>

      {!tous && (
        <>
          {options.services.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Services</p>
              <div className="flex flex-wrap gap-1.5">
                {options.services.map((s) => (
                  <button key={s.id} type="button" className={puce(cibles.services.includes(s.id))} onClick={() => basculer('services', s.id)}>
                    {s.nom}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Rôles</p>
            <div className="flex flex-wrap gap-1.5">
              {options.roles.map((r) => (
                <button key={r.code} type="button" className={puce(cibles.roles.includes(r.code))} onClick={() => basculer('roles', r.code)}>
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Personnes</p>
            <div className="relative mb-1.5">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input className="input !py-1.5 pl-8 text-sm" placeholder="Rechercher une personne…" value={filtre} onChange={(e) => setFiltre(e.target.value)} />
            </div>
            <div className="max-h-40 space-y-0.5 overflow-y-auto">
              {personnes.map((u) => (
                <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
                  <input type="checkbox" checked={cibles.users.includes(u.id)} onChange={() => basculer('users', u.id)} />
                  {u.full_name}
                </label>
              ))}
              {personnes.length === 0 && <p className="px-1.5 py-1 text-xs text-slate-400">Aucune personne trouvée.</p>}
            </div>
          </div>
        </>
      )}
      {tous && (
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <Users size={14} /> Tous les comptes actifs recevront la note et une notification.
        </p>
      )}
    </div>
  );
}
