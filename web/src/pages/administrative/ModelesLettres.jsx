import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { get, patch, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DataTable from '../../components/DataTable.jsx';
import SlideOver from '../../components/SlideOver.jsx';

const VIDE = { nom: '', categorie: '', objet: '', corps: '' };

/** Bibliothèque des modèles de lettres pour les courriers sortants. */
export default function ModelesLettres() {
  const { can } = useAuth();
  const toast = useToast();
  const canUpdate = can('administrative', 'update');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [champs, setChamps] = useState([]);
  const [edition, setEdition] = useState(null); // null | 'nouveau' | modèle
  const [form, setForm] = useState(VIDE);
  const corpsRef = useRef(null);

  const load = () => get('/administrative/modeles-lettres').then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  useEffect(() => {
    load();
    get('/administrative/modeles-lettres/champs').then(setChamps).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ouvrir = (m) => {
    setEdition(m || 'nouveau');
    setForm(m ? { nom: m.nom, categorie: m.categorie || '', objet: m.objet || '', corps: m.corps } : VIDE);
  };

  // Insère {{champ}} à la position du curseur dans le corps.
  const insererChamp = (cle) => {
    const el = corpsRef.current;
    const jeton = `{{${cle}}}`;
    if (!el) return setForm({ ...form, corps: form.corps + jeton });
    const debut = el.selectionStart ?? form.corps.length;
    const fin = el.selectionEnd ?? debut;
    const corps = form.corps.slice(0, debut) + jeton + form.corps.slice(fin);
    setForm({ ...form, corps });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(debut + jeton.length, debut + jeton.length); });
  };

  const enregistrer = async () => {
    try {
      if (edition === 'nouveau') await post('/administrative/modeles-lettres', form);
      else await patch(`/administrative/modeles-lettres/${edition.id}`, form);
      toast.success('Modèle enregistré');
      setEdition(null);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const basculerActif = async (m) => {
    try {
      await patch(`/administrative/modeles-lettres/${m.id}`, { actif: !m.actif });
      toast.success(m.actif ? 'Modèle désactivé' : 'Modèle réactivé');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const columns = [
    { key: 'nom', label: 'Modèle', render: (m) => <span className={m.actif ? '' : 'text-slate-400 line-through'}>{m.nom}</span> },
    { key: 'categorie', label: 'Catégorie', render: (m) => m.categorie || '—' },
    { key: 'objet', label: 'Objet proposé', render: (m) => m.objet || '—' },
    { key: 'nb_utilisations', label: 'Utilisations' },
    ...(canUpdate
      ? [{
          key: 'actions',
          label: '',
          render: (m) => (
            <button
              className="text-xs font-medium text-hq-blue hover:underline"
              onClick={(e) => { e.stopPropagation(); basculerActif(m); }}
            >
              {m.actif ? 'Désactiver' : 'Réactiver'}
            </button>
          ),
        }]
      : []),
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          {rows.filter((m) => m.actif).length} modèle(s) actif(s) — utilisables pour rédiger un courrier sortant depuis sa fiche.
        </p>
        {canUpdate && (
          <button className="btn-primary" onClick={() => ouvrir(null)}>
            <Plus size={18} /> Nouveau modèle
          </button>
        )}
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} onRowClick={canUpdate ? ouvrir : undefined} emptyLabel="Aucun modèle de lettre." />

      <SlideOver
        open={!!edition}
        onClose={() => setEdition(null)}
        title={edition === 'nouveau' ? 'Nouveau modèle de lettre' : `Modèle : ${edition?.nom || ''}`}
        widthClass="max-w-2xl"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Nom du modèle</label>
              <input className="input" value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} />
            </div>
            <div>
              <label className="label">Catégorie</label>
              <input className="input" placeholder="Courant, Partenariats, RH…" value={form.categorie} onChange={(e) => setForm({ ...form, categorie: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Objet proposé</label>
            <input className="input" value={form.objet} onChange={(e) => setForm({ ...form, objet: e.target.value })} />
          </div>
          <div>
            <label className="label">Corps de la lettre</label>
            <textarea
              ref={corpsRef}
              className="input font-serif"
              rows={14}
              value={form.corps}
              onChange={(e) => setForm({ ...form, corps: e.target.value })}
              placeholder={'Madame, Monsieur,\n\n…'}
            />
            <p className="mt-1 text-xs text-slate-500">Laissez une ligne vide entre deux paragraphes. Champs automatiques (cliquez pour insérer) :</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {champs.map((c) => (
                <button
                  key={c.cle}
                  type="button"
                  title={c.description}
                  onClick={() => insererChamp(c.cle)}
                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 hover:border-hq-blue hover:text-hq-blue"
                >
                  {`{{${c.cle}}}`}
                </button>
              ))}
            </div>
          </div>
          <button className="btn-primary w-full" onClick={enregistrer} disabled={form.nom.trim().length < 2 || form.corps.trim().length < 10}>
            Enregistrer le modèle
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
