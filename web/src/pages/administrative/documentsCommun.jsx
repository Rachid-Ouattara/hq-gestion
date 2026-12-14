import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { get, patch, post } from '../../lib/api.js';
import { useToast } from '../../lib/toast.jsx';

/** Valeur unique « e:<id> » / « c:<id> » / « f:<id> » ↔ champs employe_id, client_id, fournisseur_id. */
export function versRattachement(valeur) {
  const vide = { employe_id: null, client_id: null, fournisseur_id: null };
  if (!valeur) return vide;
  const [k, id] = [valeur.slice(0, 1), valeur.slice(2)];
  return { ...vide, ...(k === 'e' ? { employe_id: id } : k === 'c' ? { client_id: id } : { fournisseur_id: id }) };
}
export function depuisDocument(d) {
  if (d.employe_id) return `e:${d.employe_id}`;
  if (d.client_id) return `c:${d.client_id}`;
  if (d.fournisseur_id) return `f:${d.fournisseur_id}`;
  return '';
}
export function libelleRattachement(d) {
  if (d.employe_nom) return `Employé : ${d.employe_nom}`;
  if (d.client_nom) return `Client : ${d.client_nom}`;
  if (d.fournisseur_nom) return `Fournisseur : ${d.fournisseur_nom}`;
  return null;
}

/** Liste déroulante « Rattaché à » : employés, clients, fournisseurs. */
export function RattachementSelect({ value, onChange, disabled }) {
  const [options, setOptions] = useState({ employes: [], clients: [], fournisseurs: [] });
  useEffect(() => { get('/administrative/documents/rattachements').then(setOptions).catch(() => {}); }, []);
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      <option value="">— Aucun —</option>
      <optgroup label="Employés">
        {options.employes.map((o) => <option key={o.id} value={`e:${o.id}`}>{o.nom}{o.matricule ? ` (${o.matricule})` : ''}</option>)}
      </optgroup>
      <optgroup label="Clients">
        {options.clients.map((o) => <option key={o.id} value={`c:${o.id}`}>{o.nom}</option>)}
      </optgroup>
      <optgroup label="Fournisseurs">
        {options.fournisseurs.map((o) => <option key={o.id} value={`f:${o.id}`}>{o.nom}</option>)}
      </optgroup>
    </select>
  );
}

/** Gestion des types de documents (ajout, désactivation). */
export function TypesDocuments({ onChange }) {
  const toast = useToast();
  const [types, setTypes] = useState([]);
  const [libelle, setLibelle] = useState('');
  const load = () => get('/administrative/documents/types').then(setTypes).catch(() => {});
  useEffect(() => { load(); }, []);

  const agir = async (fn, ok) => {
    try {
      await fn();
      toast.success(ok);
      load();
      onChange?.();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className="input" placeholder="Ex. Fiche de poste, Bail, Agrément…" value={libelle} onChange={(e) => setLibelle(e.target.value)} />
        <button className="btn-primary" disabled={libelle.trim().length < 2}
          onClick={() => agir(async () => { await post('/administrative/documents/types', { libelle }); setLibelle(''); }, 'Type ajouté')}>
          <Plus size={16} /> Ajouter
        </button>
      </div>
      <ul className="divide-y divide-slate-100 text-sm">
        {types.map((t) => (
          <li key={t.code} className="flex items-center justify-between py-2">
            <span className={t.actif ? 'text-slate-700' : 'text-slate-400 line-through'}>
              {t.libelle} <span className="text-xs text-slate-400">· {t.nb_documents} document(s)</span>
            </span>
            <button className="text-xs font-medium text-hq-blue hover:underline"
              onClick={() => agir(() => patch(`/administrative/documents/types/${t.code}`, { actif: !t.actif }), t.actif ? 'Type désactivé' : 'Type réactivé')}>
              {t.actif ? 'Désactiver' : 'Réactiver'}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-400">Un type désactivé n'est plus proposé pour les nouveaux documents ; les documents existants le conservent.</p>
    </div>
  );
}
