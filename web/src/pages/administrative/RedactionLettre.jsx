import { useEffect, useState } from 'react';
import { Eye, FileSignature, Paperclip, Save, Wand2, X } from 'lucide-react';
import { get, patch, post, tokens } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';

/**
 * Rédaction de la lettre d'un courrier sortant : modèle, en-tête
 * (représentation), signataire, références, corps ; aperçu PDF et ajout
 * du PDF aux pièces jointes (pour l'envoi par e-mail).
 */
export default function RedactionLettre({ courrier, onChange, onLettreJointe }) {
  const { can } = useAuth();
  const toast = useToast();
  // Lettre verrouillée pendant le circuit de signature et une fois signée.
  const verrouillee = ['en_cours', 'signe'].includes(courrier.parapheur_statut);
  const canUpdate = can('administrative', 'update') && !verrouillee;
  const [modeles, setModeles] = useState([]);
  const [representations, setRepresentations] = useState([]);
  const [signataires, setSignataires] = useState([]);
  const [modeleChoisi, setModeleChoisi] = useState('');
  const [form, setForm] = useState(() => depuisCourrier(courrier));
  const [modifie, setModifie] = useState(false);
  const [apercu, setApercu] = useState(null);
  const [occupe, setOccupe] = useState('');

  useEffect(() => {
    if (!canUpdate) return;
    get('/administrative/modeles-lettres?actifs=1').then(setModeles).catch(() => {});
    get('/settings/representations').then(setRepresentations).catch(() => {});
    get('/administrative/courrier/affectation-options').then(setSignataires).catch(() => {});
  }, [canUpdate]);

  useEffect(() => { setForm(depuisCourrier(courrier)); setModifie(false); }, [courrier]);
  useEffect(() => () => { if (apercu) URL.revokeObjectURL(apercu); }, [apercu]);

  const maj = (champ, valeur) => { setForm((f) => ({ ...f, [champ]: valeur })); setModifie(true); };

  const appliquerModele = async () => {
    if (form.corps.trim() && !window.confirm('Remplacer le texte actuel par celui du modèle ?')) return;
    try {
      const r = await post(`/administrative/courrier/${courrier.id}/lettre/modele`, {
        modele_id: modeleChoisi,
        representation_id: form.representation_id || null,
        signataire_id: form.signataire_id || null,
        signataire_titre: form.signataire_titre,
      });
      setForm((f) => ({ ...f, corps: r.corps, objet: r.objet || f.objet, modele_id: r.modele_id }));
      setModifie(true);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const enregistrer = async () => {
    setOccupe('enregistrer');
    try {
      await patch(`/administrative/courrier/${courrier.id}/lettre`, form);
      toast.success('Lettre enregistrée');
      setModifie(false);
      onChange();
      return true;
    } catch (e) {
      toast.error(e.message);
      return false;
    } finally {
      setOccupe('');
    }
  };

  // L'aperçu et la pièce jointe partent de la version enregistrée : on
  // enregistre d'abord si le texte a changé.
  const avecEnregistrement = async (action) => (modifie && canUpdate ? (await enregistrer()) && action() : action());

  const voirApercu = () => avecEnregistrement(async () => {
    setOccupe('apercu');
    try {
      const res = await fetch(`/api/administrative/courrier/${courrier.id}/lettre/pdf`, { headers: { Authorization: `Bearer ${tokens.access}` } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Aperçu indisponible');
      setApercu(URL.createObjectURL(await res.blob()));
    } catch (e) {
      toast.error(e.message);
    } finally {
      setOccupe('');
    }
  });

  const joindre = () => avecEnregistrement(async () => {
    setOccupe('joindre');
    try {
      const r = await post(`/administrative/courrier/${courrier.id}/lettre/joindre`, {});
      toast.success(r.remplacee ? 'PDF de la lettre mis à jour dans les pièces jointes' : 'PDF de la lettre ajouté aux pièces jointes');
      onLettreJointe?.();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setOccupe('');
    }
  });

  const redigee = Boolean(courrier.lettre_corps?.trim());
  if (!canUpdate && !redigee) return null;

  return (
    <section className="card mb-6 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-400">
          <FileSignature size={16} /> Lettre
        </h2>
        {modifie && <span className="text-xs text-hq-orange-dark">Modifications non enregistrées</span>}
        {verrouillee && <span className="text-xs text-slate-400">{courrier.parapheur_statut === 'signe' ? 'Lettre signée : non modifiable' : 'En cours de signature : non modifiable'}</span>}
      </div>

      {canUpdate && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-3">
            <div className="min-w-[14rem] flex-1">
              <label className="label">Partir d'un modèle</label>
              <select className="input" value={modeleChoisi} onChange={(e) => setModeleChoisi(e.target.value)}>
                <option value="">— Choisir un modèle —</option>
                {modeles.map((m) => <option key={m.id} value={m.id}>{m.categorie ? `${m.categorie} · ` : ''}{m.nom}</option>)}
              </select>
            </div>
            <button className="btn-ghost" onClick={appliquerModele} disabled={!modeleChoisi}>
              <Wand2 size={16} /> Appliquer
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">En-tête (représentation)</label>
              <select className="input" value={form.representation_id} onChange={(e) => maj('representation_id', e.target.value)}>
                <option value="">Par défaut</option>
                {representations.map((r) => <option key={r.id} value={r.id}>{r.pays} — {r.nom_legal}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Lieu</label>
              <input className="input" placeholder="Ex. Ouagadougou" value={form.lieu} onChange={(e) => maj('lieu', e.target.value)} />
            </div>
            <div>
              <label className="label">Signataire</label>
              <select className="input" value={form.signataire_id} onChange={(e) => maj('signataire_id', e.target.value)}>
                <option value="">— Aucun —</option>
                {signataires.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Titre du signataire</label>
              <input className="input" placeholder="Ex. Le Directeur Général" value={form.signataire_titre} onChange={(e) => maj('signataire_titre', e.target.value)} />
            </div>
            <div>
              <label className="label">V/Réf (si différente du courrier d'origine)</label>
              <input className="input" value={form.v_ref} onChange={(e) => maj('v_ref', e.target.value)} />
            </div>
            <div>
              <label className="label">Objet</label>
              <input className="input" value={form.objet} onChange={(e) => maj('objet', e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label">Texte de la lettre</label>
            <textarea
              className="input font-serif leading-relaxed"
              rows={14}
              placeholder="Choisissez un modèle ou rédigez directement. Laissez une ligne vide entre deux paragraphes."
              value={form.corps}
              onChange={(e) => maj('corps', e.target.value)}
            />
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {canUpdate && (
          <button className="btn-primary" onClick={enregistrer} disabled={!!occupe || !modifie}>
            <Save size={16} /> {occupe === 'enregistrer' ? 'Enregistrement…' : 'Enregistrer la lettre'}
          </button>
        )}
        <button className="btn-ghost" onClick={voirApercu} disabled={!!occupe || !(form.corps.trim() || redigee)}>
          <Eye size={16} /> {occupe === 'apercu' ? 'Préparation…' : 'Aperçu PDF'}
        </button>
        {canUpdate && (
          <button className="btn-ghost" onClick={joindre} disabled={!!occupe || !(form.corps.trim() || redigee)}>
            <Paperclip size={16} /> {occupe === 'joindre' ? 'Préparation…' : 'Joindre le PDF au courrier'}
          </button>
        )}
      </div>

      {apercu && (
        <div className="mt-4">
          <div className="mb-1 flex justify-end">
            <button className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700" onClick={() => setApercu(null)}>
              <X size={14} /> Fermer l'aperçu
            </button>
          </div>
          <iframe src={apercu} title="Aperçu de la lettre" className="h-[75vh] w-full rounded-lg border border-slate-200" />
        </div>
      )}
    </section>
  );
}

function depuisCourrier(c) {
  return {
    corps: c.lettre_corps || '',
    objet: c.objet || '',
    modele_id: c.lettre_modele_id || null,
    representation_id: c.lettre_representation_id || '',
    signataire_id: c.lettre_signataire_id || '',
    signataire_titre: c.lettre_signataire_titre || '',
    lieu: c.lettre_lieu || '',
    v_ref: c.lettre_v_ref || '',
  };
}
