import { useEffect, useState } from 'react';
import { Building2, FileText, Globe2, Plus, Star } from 'lucide-react';
import { get, patch, post, del } from '../lib/api.js';
import { useToast } from '../lib/toast.jsx';
import DataTable from '../components/DataTable.jsx';
import SlideOver from '../components/SlideOver.jsx';

const EMPTY_FORM = { nom_legal: '', adresse: '', telephone: '', email: '', numero_fiscal: '', webmail_url: '' };
const EMPTY_REP_FORM = { pays: '', nom_legal: '', adresse: '', telephone: '', email: '', numero_fiscal: '' };
const TYPE_CONTRAT_LABEL = { cdi: 'CDI', cdd: 'CDD', stage: 'Stage', consultant: 'Consultant' };

export default function Parametres() {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [representations, setRepresentations] = useState([]);
  const [repLoading, setRepLoading] = useState(true);
  const [repOpen, setRepOpen] = useState(false);
  const [repForm, setRepForm] = useState(EMPTY_REP_FORM);

  const [modeles, setModeles] = useState([]);
  const [modelesLoading, setModelesLoading] = useState(true);
  const [savingModele, setSavingModele] = useState(null);

  useEffect(() => {
    get('/settings/entreprise')
      .then((p) => setForm({
        nom_legal: p.nom_legal || '',
        adresse: p.adresse || '',
        telephone: p.telephone || '',
        email: p.email || '',
        numero_fiscal: p.numero_fiscal || '',
        webmail_url: p.webmail_url || '',
      }))
      .catch((e) => toast.error(e.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadRepresentations = () => {
    get('/settings/representations').then(setRepresentations).catch((e) => toast.error(e.message)).finally(() => setRepLoading(false));
  };
  useEffect(() => { loadRepresentations(); }, []);

  useEffect(() => {
    get('/rh/modeles-contrats').then(setModeles).catch((e) => toast.error(e.message)).finally(() => setModelesLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const modifierModele = (type_contrat, corps) => {
    setModeles((cur) => cur.map((m) => (m.type_contrat === type_contrat ? { ...m, corps } : m)));
  };

  const enregistrerModele = async (type_contrat) => {
    const modele = modeles.find((m) => m.type_contrat === type_contrat);
    setSavingModele(type_contrat);
    try {
      await patch(`/rh/modeles-contrats/${type_contrat}`, { corps: modele.corps });
      toast.success('Modèle enregistré');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSavingModele(null);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await patch('/settings/entreprise', form);
      toast.success('Enregistré');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const submitRepresentation = async () => {
    try {
      await post('/settings/representations', repForm);
      setRepForm(EMPTY_REP_FORM);
      setRepOpen(false);
      toast.success('Enregistré');
      loadRepresentations();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const definirDefaut = async (r) => {
    try {
      await patch(`/settings/representations/${r.id}/defaut`, {});
      toast.success('Représentation par défaut mise à jour');
      loadRepresentations();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const supprimerRepresentation = async (r) => {
    if (!window.confirm(`Supprimer la représentation « ${r.pays} » ?`)) return;
    try {
      await del(`/settings/representations/${r.id}`);
      toast.success('Supprimé');
      loadRepresentations();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (loading) return null;

  const repColumns = [
    { key: 'pays', label: 'Pays' },
    { key: 'nom_legal', label: 'Nom légal' },
    { key: 'numero_fiscal', label: 'Numéro fiscal', render: (r) => r.numero_fiscal || '—' },
    {
      key: 'est_defaut',
      label: 'Statut',
      render: (r) => r.est_defaut ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
          <Star size={12} /> Par défaut
        </span>
      ) : (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">—</span>
      ),
    },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <div className="flex items-center justify-end gap-3">
          {!r.est_defaut && (
            <button className="text-xs text-hq-blue hover:underline" onClick={() => definirDefaut(r)}>Définir par défaut</button>
          )}
          {!r.est_defaut && (
            <button className="text-xs text-red-600 hover:underline" onClick={() => supprimerRepresentation(r)}>Supprimer</button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <header className="mb-6 flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-hq-blue">
            <Building2 size={20} className="text-white" />
          </span>
          <div>
            <h1 className="text-xl font-semibold text-hq-blue">Paramètres entreprise</h1>
            <p className="text-sm text-slate-500">Coordonnées utilisées en en-tête des bons de commande et bulletins de paie.</p>
          </div>
        </header>

        <div className="card max-w-xl space-y-3 p-5">
          <div>
            <label className="label">Nom légal</label>
            <input className="input" value={form.nom_legal} onChange={(e) => setForm({ ...form, nom_legal: e.target.value })} />
          </div>
          <div>
            <label className="label">Adresse</label>
            <input className="input" value={form.adresse} onChange={(e) => setForm({ ...form, adresse: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Téléphone</label>
              <input className="input" value={form.telephone} onChange={(e) => setForm({ ...form, telephone: e.target.value })} />
            </div>
            <div>
              <label className="label">Email</label>
              <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Numéro fiscal (IFU)</label>
            <input className="input" value={form.numero_fiscal} onChange={(e) => setForm({ ...form, numero_fiscal: e.target.value })} />
          </div>
          <div>
            <label className="label">Adresse du webmail professionnel</label>
            <input
              className="input"
              type="url"
              value={form.webmail_url}
              onChange={(e) => setForm({ ...form, webmail_url: e.target.value })}
              placeholder="Ex. https://mail.google.com ou https://outlook.office.com"
            />
            <p className="mt-1 text-xs text-slate-400">Ouverte par le bouton « Ouvrir la messagerie » du module Courrier.</p>
          </div>
          <button className="btn-primary" onClick={save} disabled={saving || !form.nom_legal.trim()}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>

      <div>
        <header className="mb-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-hq-orange">
              <Globe2 size={20} className="text-white" />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-hq-blue">Représentations par pays</h2>
              <p className="text-sm text-slate-500">Coordonnées utilisées en en-tête des pro forma et factures, selon le pays d'émission choisi.</p>
            </div>
          </div>
          <button className="btn-primary" onClick={() => setRepOpen(true)}>
            <Plus size={18} /> Nouvelle représentation
          </button>
        </header>

        <DataTable columns={repColumns} rows={representations} loading={repLoading} emptyLabel="Aucune représentation enregistrée." />
      </div>

      <div>
        <header className="mb-6 flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-700">
            <FileText size={20} className="text-white" />
          </span>
          <div>
            <h2 className="text-xl font-semibold text-hq-blue">Modèles de contrats</h2>
            <p className="text-sm text-slate-500">Corps du contrat généré en PDF, avec champs de fusion {'{{placeholder}}'} (nom, prenom, matricule, poste, entite, site_mention, date_debut, date_fin, date_fin_mention, motif, salaire_base, date_jour).</p>
          </div>
        </header>

        {!modelesLoading && (
          <div className="space-y-4">
            {modeles.map((m) => (
              <div key={m.type_contrat} className="card space-y-2 p-5">
                <label className="label">{TYPE_CONTRAT_LABEL[m.type_contrat] || m.type_contrat}</label>
                <textarea
                  className="input font-mono text-xs"
                  rows={8}
                  value={m.corps}
                  onChange={(e) => modifierModele(m.type_contrat, e.target.value)}
                />
                <button
                  className="btn-primary"
                  onClick={() => enregistrerModele(m.type_contrat)}
                  disabled={savingModele === m.type_contrat}
                >
                  {savingModele === m.type_contrat ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <SlideOver open={repOpen} onClose={() => setRepOpen(false)} title="Nouvelle représentation">
        <div className="space-y-3">
          <div>
            <label className="label">Pays</label>
            <input className="input" value={repForm.pays} onChange={(e) => setRepForm({ ...repForm, pays: e.target.value })} placeholder="Ex. Côte d'Ivoire" />
          </div>
          <div>
            <label className="label">Nom légal</label>
            <input className="input" value={repForm.nom_legal} onChange={(e) => setRepForm({ ...repForm, nom_legal: e.target.value })} placeholder="Ex. Headquarters CI SARL" />
          </div>
          <div>
            <label className="label">Adresse</label>
            <input className="input" value={repForm.adresse} onChange={(e) => setRepForm({ ...repForm, adresse: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Téléphone</label>
              <input className="input" value={repForm.telephone} onChange={(e) => setRepForm({ ...repForm, telephone: e.target.value })} />
            </div>
            <div>
              <label className="label">Email</label>
              <input className="input" type="email" value={repForm.email} onChange={(e) => setRepForm({ ...repForm, email: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Numéro fiscal</label>
            <input className="input" value={repForm.numero_fiscal} onChange={(e) => setRepForm({ ...repForm, numero_fiscal: e.target.value })} />
          </div>
          <button
            className="btn-primary w-full"
            onClick={submitRepresentation}
            disabled={!repForm.pays.trim() || !repForm.nom_legal.trim()}
          >
            Enregistrer
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
