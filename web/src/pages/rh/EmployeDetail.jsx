import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, ChevronDown, ChevronUp, Download, FileEdit, LogOut, Pencil, Plus, RefreshCw, XCircle } from 'lucide-react';
import { get, patch, post, downloadFile, tokens, uploadFile } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import SlideOver from '../../components/SlideOver.jsx';
import AttachmentsPanel from '../../components/AttachmentsPanel.jsx';
import {
  CONTRAT_STATUT, EMPLOYE_STATUT, TYPE_CONTRAT_LABEL, SEXE_LABEL, TYPE_PIECE_LABEL,
  SITUATION_MATRIMONIALE_LABEL, MODE_PAIEMENT_LABEL, DOCUMENT_EMPLOYE_CATEGORIES,
  AVENANT_TYPE_LABEL, PERIODE_ESSAI_STATUT,
} from './statusMaps.js';

const EMPTY_CONTRAT = { type_contrat: 'cdi', poste: '', date_debut: '', date_fin: '', motif: '', salaire_base: '0', notes: '' };
const EMPTY_AVENANT = { type_modification: 'salaire', nouvelle_valeur: '', date_effet: '', motif: '' };

export default function EmployeDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const [employe, setEmploye] = useState(null);
  const [contrats, setContrats] = useState([]);
  const [error, setError] = useState('');
  const [photoUrl, setPhotoUrl] = useState(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const fileInputRef = useRef(null);
  const [expandedId, setExpandedId] = useState(null);

  const [open, setOpen] = useState(false);
  const [isRenewal, setIsRenewal] = useState(null); // contrat id being renewed, or null for "nouveau"
  const [form, setForm] = useState(EMPTY_CONTRAT);

  const [arrivee, setArrivee] = useState([]);
  const [depart, setDepart] = useState([]);

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState(null);

  const [avenantsParContrat, setAvenantsParContrat] = useState({});
  const [avenantOpen, setAvenantOpen] = useState(false);
  const [avenantContratId, setAvenantContratId] = useState(null);
  const [avenantForm, setAvenantForm] = useState(EMPTY_AVENANT);
  const [renouvellementInfo, setRenouvellementInfo] = useState(null);
  const [sites, setSites] = useState([]);

  const canCreate = can('rh', 'create');
  const canUpdate = can('rh', 'update');

  const load = useCallback(() => {
    get(`/rh/employes/${id}`).then(setEmploye).catch((e) => setError(e.message));
    get(`/rh/contrats?employe_id=${id}`).then(setContrats).catch(() => {});
    get(`/rh/checklists?employe_id=${id}&type=arrivee`).then(setArrivee).catch(() => {});
    get(`/rh/checklists?employe_id=${id}&type=depart`).then(setDepart).catch(() => {});
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { get('/rh/sites?is_active=true').then(setSites).catch(() => {}); }, []);

  useEffect(() => {
    if (!employe?.photo_chemin) { setPhotoUrl(null); return; }
    let objectUrl;
    let cancelled = false;
    fetch(`/api/rh/employes/${employe.id}/photo`, { headers: { Authorization: `Bearer ${tokens.access}` } })
      .then((res) => (res.ok ? res.blob() : Promise.reject()))
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPhotoUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [employe?.id, employe?.photo_chemin]);

  const onPhotoSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('fichier', file);
      await uploadFile(`/rh/employes/${id}/photo`, fd);
      toast.success('Photo mise à jour');
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const ouvrirNouveauContrat = () => {
    setIsRenewal(null);
    setForm(EMPTY_CONTRAT);
    setOpen(true);
  };

  const ouvrirRenouvellement = async (contrat) => {
    setIsRenewal(contrat.id);
    setForm({
      type_contrat: contrat.type_contrat,
      poste: contrat.poste || '',
      date_debut: '',
      date_fin: '',
      motif: '',
      salaire_base: String(contrat.salaire_base),
      notes: '',
    });
    setRenouvellementInfo(null);
    setOpen(true);
    try {
      const info = await get(`/rh/contrats/${contrat.id}/renouvellement-info`);
      setRenouvellementInfo(info);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const submitContrat = async () => {
    try {
      const payload = { ...form, salaire_base: Number(form.salaire_base) };
      if (isRenewal) {
        await post(`/rh/contrats/${isRenewal}/renouveler`, payload);
      } else {
        await post('/rh/contrats', { ...payload, employe_id: id });
      }
      setOpen(false);
      toast.success('Enregistré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const changerStatutContrat = async (contratId, statut) => {
    try {
      await patch(`/rh/contrats/${contratId}/statut`, { statut });
      toast.success('Mis à jour');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const telechargerContratPdf = async (contrat) => {
    try {
      await downloadFile(`/rh/contrats/${contrat.id}/pdf`, `${contrat.numero}.pdf`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const toggleSignature = async (contrat) => {
    try {
      await patch(`/rh/contrats/${contrat.id}/signature`, { signe: !contrat.signe });
      toast.success('Mis à jour');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const confirmerPeriodeEssai = async (contratId) => {
    try {
      await post(`/rh/contrats/${contratId}/periode-essai/confirmer`, {});
      toast.success("Période d'essai confirmée");
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const romprePeriodeEssai = async (contratId) => {
    if (!window.confirm("Rompre la période d'essai ?")) return;
    try {
      await post(`/rh/contrats/${contratId}/periode-essai/rompre`, {});
      toast.success("Période d'essai rompue");
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const chargerAvenants = async (contratId) => {
    try {
      const rows = await get(`/rh/contrats/${contratId}/avenants`);
      setAvenantsParContrat((cur) => ({ ...cur, [contratId]: rows }));
    } catch (e) {
      toast.error(e.message);
    }
  };

  const ouvrirAvenant = (contratId) => {
    setAvenantContratId(contratId);
    setAvenantForm(EMPTY_AVENANT);
    setAvenantOpen(true);
  };

  const submitAvenant = async () => {
    try {
      await post(`/rh/contrats/${avenantContratId}/avenants`, avenantForm);
      setAvenantOpen(false);
      toast.success('Enregistré');
      chargerAvenants(avenantContratId);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const changerStatutEmploye = async (statut) => {
    try {
      await patch(`/rh/employes/${id}/statut`, { statut });
      toast.success('Mis à jour');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const ouvrirEdition = () => {
    setEditForm({
      telephone: employe.telephone || '', telephone2: employe.telephone2 || '', email: employe.email || '',
      adresse: employe.adresse || '', ville: employe.ville || '',
      personne_urgence_nom: employe.personne_urgence_nom || '', personne_urgence_telephone: employe.personne_urgence_telephone || '',
      numero_piece_identite: employe.numero_piece_identite || '', date_expiration_piece: employe.date_expiration_piece ? employe.date_expiration_piece.slice(0, 10) : '',
      type_piece_identite: employe.type_piece_identite || '',
      numero_cnss: employe.numero_cnss || '', numero_ifu: employe.numero_ifu || '',
      situation_matrimoniale: employe.situation_matrimoniale || '', conjoint_nom: employe.conjoint_nom || '',
      categorie: employe.categorie || '', echelon: employe.echelon || '', salaire_base: String(employe.salaire_base ?? 0),
      mode_paiement: employe.mode_paiement || '', banque: employe.banque || '', rib_ou_mobile: employe.rib_ou_mobile || '',
      diplomes: employe.diplomes || '', langues: employe.langues || '', competences: employe.competences || '',
      date_effet: new Date().toISOString().slice(0, 10),
    });
    setEditOpen(true);
  };

  const submitEdition = async () => {
    try {
      await patch(`/rh/employes/${id}`, {
        ...editForm,
        salaire_base: Number(editForm.salaire_base),
        type_piece_identite: editForm.type_piece_identite || null,
        situation_matrimoniale: editForm.situation_matrimoniale || null,
        mode_paiement: editForm.mode_paiement || null,
      });
      setEditOpen(false);
      toast.success('Mis à jour');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const toggleChecklistItem = async (item) => {
    try {
      await patch(`/rh/checklists/items/${item.id}`, { checked: !item.checked });
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const demarrerDepart = async () => {
    try {
      await post(`/rh/checklists/${id}/depart`, {});
      toast.success('Processus de départ démarré');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!employe) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  return (
    <div>
      <button onClick={() => navigate('/modules/rh/employes')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue">
        <ArrowLeft size={16} /> Retour au dossier du personnel
      </button>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-1">
          <div className="flex flex-col items-center text-center">
            <div className="relative">
              <div className="grid h-28 w-28 place-items-center overflow-hidden rounded-full bg-hq-blue-light text-2xl font-semibold text-hq-blue">
                {photoUrl ? <img src={photoUrl} alt={`${employe.nom} ${employe.prenom}`} className="h-full w-full object-cover" /> : `${employe.nom?.[0] || ''}${employe.prenom?.[0] || ''}`}
              </div>
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={onPhotoSelected} />
              <button
                className="absolute bottom-0 right-0 grid h-8 w-8 place-items-center rounded-full bg-hq-orange text-white shadow hover:bg-hq-orange-dark"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingPhoto}
                title="Changer la photo"
              >
                <Camera size={14} />
              </button>
            </div>
            <h1 className="mt-3 text-lg font-semibold text-hq-blue">{employe.nom} {employe.prenom}</h1>
            <p className="text-sm text-slate-500">{employe.poste}</p>
            {canUpdate ? (
              <select
                className="input mt-2 !w-auto !py-1 text-xs"
                value={employe.statut}
                onChange={(e) => changerStatutEmploye(e.target.value)}
              >
                {Object.entries(EMPLOYE_STATUT).map(([code, s]) => (
                  <option key={code} value={code}>{s.label}</option>
                ))}
              </select>
            ) : (
              <div className="mt-2"><StatusBadge status={employe.statut} map={EMPLOYE_STATUT} /></div>
            )}
            {employe.responsable_nom && (
              <p className="mt-2 text-xs text-slate-400">Responsable : {employe.responsable_nom} {employe.responsable_prenom}</p>
            )}
          </div>
        </section>

        <section className="card p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Informations</h2>
            {canUpdate && (
              <button className="flex items-center gap-1 text-xs text-hq-blue hover:underline" onClick={ouvrirEdition}>
                <Pencil size={13} /> Modifier
              </button>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-slate-400">Matricule</dt><dd className="text-slate-700">{employe.matricule}</dd></div>
            <div><dt className="text-slate-400">Entité</dt><dd className="text-slate-700">{employe.entite_nom || '—'}</dd></div>
            <div><dt className="text-slate-400">Type de contrat</dt><dd className="text-slate-700">{TYPE_CONTRAT_LABEL[employe.type_contrat] || employe.type_contrat}</dd></div>
            <div><dt className="text-slate-400">Date d'embauche</dt><dd className="text-slate-700">{employe.date_embauche ? new Date(employe.date_embauche).toLocaleDateString('fr-FR') : '—'}</dd></div>
            <div><dt className="text-slate-400">Catégorie / Échelon</dt><dd className="text-slate-700">{employe.categorie || '—'} {employe.echelon ? `/ ${employe.echelon}` : ''}</dd></div>
            <div><dt className="text-slate-400">Salaire de base</dt><dd className="text-slate-700">{Number(employe.salaire_base).toLocaleString('fr-FR')}</dd></div>
            <div><dt className="text-slate-400">Téléphone</dt><dd className="text-slate-700">{employe.telephone || '—'}</dd></div>
            <div><dt className="text-slate-400">E-mail</dt><dd className="text-slate-700">{employe.email || '—'}</dd></div>
            <div><dt className="text-slate-400">Sexe</dt><dd className="text-slate-700">{SEXE_LABEL[employe.sexe] || '—'}</dd></div>
            <div><dt className="text-slate-400">Date de naissance</dt><dd className="text-slate-700">{employe.date_naissance ? new Date(employe.date_naissance).toLocaleDateString('fr-FR') : '—'}</dd></div>
            <div><dt className="text-slate-400">Pièce d'identité</dt><dd className="text-slate-700">{employe.numero_piece_identite ? `${TYPE_PIECE_LABEL[employe.type_piece_identite] || ''} ${employe.numero_piece_identite}` : '—'}</dd></div>
            <div><dt className="text-slate-400">Expiration pièce</dt><dd className="text-slate-700">{employe.date_expiration_piece ? new Date(employe.date_expiration_piece).toLocaleDateString('fr-FR') : '—'}</dd></div>
            <div><dt className="text-slate-400">Situation matrimoniale</dt><dd className="text-slate-700">{SITUATION_MATRIMONIALE_LABEL[employe.situation_matrimoniale] || '—'}</dd></div>
            <div><dt className="text-slate-400">Mode de paiement</dt><dd className="text-slate-700">{MODE_PAIEMENT_LABEL[employe.mode_paiement] || '—'}</dd></div>
            <div><dt className="text-slate-400">Numéro CNSS</dt><dd className="text-slate-700">{employe.numero_cnss || '—'}</dd></div>
            <div><dt className="text-slate-400">Numéro IFU</dt><dd className="text-slate-700">{employe.numero_ifu || '—'}</dd></div>
            <div className="col-span-2"><dt className="text-slate-400">Adresse</dt><dd className="text-slate-700">{employe.adresse || '—'}{employe.ville ? `, ${employe.ville}` : ''}</dd></div>
            <div className="col-span-2"><dt className="text-slate-400">Personne à prévenir</dt><dd className="text-slate-700">{employe.personne_urgence_nom ? `${employe.personne_urgence_nom} — ${employe.personne_urgence_telephone || '—'}` : '—'}</dd></div>
          </dl>

          {employe.enfants?.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Enfants</h3>
              <ul className="text-sm text-slate-600">
                {employe.enfants.map((en) => (
                  <li key={en.id}>{en.nom}{en.date_naissance ? ` — né(e) le ${new Date(en.date_naissance).toLocaleDateString('fr-FR')}` : ''}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {employe.completude && (
        <section className="card mt-6 p-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Complétude du dossier</h2>
            <span className="text-sm font-medium text-hq-blue">{employe.completude.pourcentage}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-2 rounded-full bg-hq-blue" style={{ width: `${employe.completude.pourcentage}%` }} />
          </div>
          {employe.completude.manquantes.length > 0 && (
            <p className="mt-2 text-xs text-slate-400">
              Pièces manquantes : {employe.completude.manquantes.map((m) => m.label).join(', ')}
            </p>
          )}
        </section>
      )}

      {employe.chronologie?.length > 0 && (
        <section className="card mt-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Chronologie</h2>
          <ul className="space-y-2 text-sm">
            {employe.chronologie.map((c, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="text-xs text-slate-400">{new Date(c.date).toLocaleDateString('fr-FR')}</span>
                <span className="text-slate-700">{c.libelle}{c.createdByNom ? ` — ${c.createdByNom}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card mt-6 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Contrats</h2>
          {canCreate && (
            <button className="btn-ghost !py-1.5 text-xs" onClick={ouvrirNouveauContrat}>
              <Plus size={14} /> Nouveau contrat
            </button>
          )}
        </div>
        <div className="divide-y divide-slate-100">
          {contrats.map((c) => {
            const isExpanded = expandedId === c.id;
            return (
              <div key={c.id}>
                <button
                  className="flex w-full items-center justify-between gap-3 py-3 text-left"
                  onClick={() => {
                    const next = isExpanded ? null : c.id;
                    setExpandedId(next);
                    if (next && !avenantsParContrat[next]) chargerAvenants(next);
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-700">{c.numero}</span>
                    <span className="text-xs text-slate-400">{TYPE_CONTRAT_LABEL[c.type_contrat]}</span>
                    {c.echeance_proche && (
                      <span className="flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
                        <AlertTriangle size={12} /> Échéance proche
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">
                      {new Date(c.date_debut).toLocaleDateString('fr-FR')} → {c.date_fin ? new Date(c.date_fin).toLocaleDateString('fr-FR') : 'indéterminée'}
                    </span>
                    <StatusBadge status={c.statut} map={CONTRAT_STATUT} />
                    {isExpanded ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                  </div>
                </button>
                {isExpanded && (
                  <div className="pb-4 pl-1">
                    <p className="mb-2 text-sm text-slate-600">Salaire de base : {Number(c.salaire_base).toLocaleString('fr-FR')}</p>
                    {c.notes && <p className="mb-2 text-sm text-slate-600">{c.notes}</p>}
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <button className="btn-ghost !py-1.5 text-xs" onClick={() => telechargerContratPdf(c)}>
                        <Download size={13} /> PDF
                      </button>
                      {canCreate && (
                        <button className="btn-ghost !py-1.5 text-xs" onClick={() => toggleSignature(c)}>
                          {c.signe ? <CheckCircle2 size={13} className="text-emerald-600" /> : <XCircle size={13} className="text-slate-400" />}
                          {c.signe ? 'Signé' : 'Non signé'}
                        </button>
                      )}
                      {c.periode_essai_statut && (
                        <StatusBadge status={c.periode_essai_statut} map={PERIODE_ESSAI_STATUT} />
                      )}
                      {c.periode_essai_statut === 'en_cours' && canCreate && (
                        <>
                          <button className="btn-ghost !py-1.5 text-xs" onClick={() => confirmerPeriodeEssai(c.id)}>
                            Confirmer la période d'essai
                          </button>
                          <button className="btn-ghost !py-1.5 text-xs text-red-600" onClick={() => romprePeriodeEssai(c.id)}>
                            Rompre
                          </button>
                        </>
                      )}
                    </div>
                    {c.statut === 'actif' && canCreate && (
                      <div className="mb-3 flex gap-2">
                        <button className="btn-accent !py-1.5 text-xs" onClick={() => ouvrirRenouvellement(c)}>
                          <RefreshCw size={13} /> Renouveler
                        </button>
                        <button className="btn-ghost !py-1.5 text-xs" onClick={() => changerStatutContrat(c.id, 'resilie')}>
                          Résilier
                        </button>
                      </div>
                    )}
                    <div className="mb-3">
                      <div className="mb-1 flex items-center justify-between">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Avenants</h3>
                        {canCreate && (
                          <button className="btn-ghost !py-1 text-xs" onClick={() => ouvrirAvenant(c.id)}>
                            <FileEdit size={12} /> Nouvel avenant
                          </button>
                        )}
                      </div>
                      {(avenantsParContrat[c.id] || []).length === 0 && (
                        <p className="text-xs text-slate-400">Aucun avenant.</p>
                      )}
                      <ul className="space-y-1">
                        {(avenantsParContrat[c.id] || []).map((a) => (
                          <li key={a.id} className="flex items-center justify-between gap-2 text-xs text-slate-600">
                            <span>
                              {a.numero} — {AVENANT_TYPE_LABEL[a.type_modification]} : {a.ancienne_valeur} → {a.nouvelle_valeur}
                            </span>
                            <span className="text-slate-400">
                              {new Date(a.date_effet).toLocaleDateString('fr-FR')} {a.applique ? '(appliqué)' : '(à venir)'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <AttachmentsPanel moduleCode="rh" entityType="contrat" entityId={c.id} />
                  </div>
                )}
              </div>
            );
          })}
          {contrats.length === 0 && <p className="py-6 text-center text-sm text-slate-400">Aucun contrat enregistré.</p>}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card mt-6 p-5">
          <h2 className="mb-3 flex items-center justify-between text-sm font-semibold uppercase tracking-wider text-slate-400">
            Intégration
            <span className="normal-case text-slate-400">{arrivee.filter((i) => i.checked).length}/{arrivee.length} étapes</span>
          </h2>
          <ul className="space-y-2">
            {arrivee.map((item) => (
              <li key={item.id} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={item.checked}
                  disabled={!canUpdate}
                  onChange={() => toggleChecklistItem(item)}
                />
                <div>
                  <p className={item.checked ? 'text-slate-400 line-through' : 'text-slate-700'}>{item.label}</p>
                  {item.checked && item.checked_at && (
                    <p className="text-xs text-slate-400">
                      {new Date(item.checked_at).toLocaleDateString('fr-FR')}{item.checked_by_nom ? ` · ${item.checked_by_nom}` : ''}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card mt-6 p-5">
          <h2 className="mb-3 flex items-center justify-between text-sm font-semibold uppercase tracking-wider text-slate-400">
            Départ
            {depart.length > 0 && (
              <span className="normal-case text-slate-400">{depart.filter((i) => i.checked).length}/{depart.length} étapes</span>
            )}
          </h2>
          {depart.length === 0 ? (
            employe.statut !== 'sorti' && canCreate ? (
              <button className="btn-ghost !py-1.5 text-xs" onClick={demarrerDepart}>
                <LogOut size={14} /> Démarrer le processus de départ
              </button>
            ) : (
              <p className="text-sm text-slate-400">Aucun processus de départ en cours.</p>
            )
          ) : (
            <ul className="space-y-2">
              {depart.map((item) => (
                <li key={item.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={item.checked}
                    disabled={!canUpdate}
                    onChange={() => toggleChecklistItem(item)}
                  />
                  <div>
                    <p className={item.checked ? 'text-slate-400 line-through' : 'text-slate-700'}>{item.label}</p>
                    {item.checked && item.checked_at && (
                      <p className="text-xs text-slate-400">
                        {new Date(item.checked_at).toLocaleDateString('fr-FR')}{item.checked_by_nom ? ` · ${item.checked_by_nom}` : ''}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-6">
        <AttachmentsPanel moduleCode="rh" entityType="employe" entityId={id} canDelete categories={DOCUMENT_EMPLOYE_CATEGORIES} />
      </div>

      <SlideOver open={open} onClose={() => setOpen(false)} title={isRenewal ? 'Renouveler le contrat' : 'Nouveau contrat'}>
        <div className="space-y-3">
          {isRenewal && (
            <div className="rounded-md bg-slate-50 p-3 text-xs text-slate-600">
              {renouvellementInfo ? (
                <>
                  <p>
                    Renouvellements : {renouvellementInfo.nombre_renouvellements}/{renouvellementInfo.limite_renouvellements} ·
                    {' '}Durée cumulée : {renouvellementInfo.duree_cumulee_mois}/{renouvellementInfo.limite_duree_mois} mois
                  </p>
                  {renouvellementInfo.limite_atteinte && (
                    <p className="mt-1 flex items-center gap-1 font-medium text-red-600">
                      <AlertTriangle size={12} /> Limite légale atteinte — envisager une transformation en CDI.
                    </p>
                  )}
                </>
              ) : (
                <p>Chargement des informations de renouvellement…</p>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Type de contrat</label>
              <select className="input" value={form.type_contrat} onChange={(e) => setForm({ ...form, type_contrat: e.target.value })}>
                {Object.entries(TYPE_CONTRAT_LABEL).map(([code, label]) => (
                  <option key={code} value={code}>{label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Poste</label>
              <input className="input" value={form.poste} onChange={(e) => setForm({ ...form, poste: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Date de début</label>
              <input className="input" type="date" value={form.date_debut} onChange={(e) => setForm({ ...form, date_debut: e.target.value })} />
            </div>
            <div>
              <label className="label">Date de fin (optionnel)</label>
              <input className="input" type="date" value={form.date_fin} onChange={(e) => setForm({ ...form, date_fin: e.target.value })} />
            </div>
          </div>
          {form.type_contrat === 'cdd' && (
            <div>
              <label className="label">Motif du CDD</label>
              <input className="input" value={form.motif} onChange={(e) => setForm({ ...form, motif: e.target.value })} />
            </div>
          )}
          <div>
            <label className="label">Salaire de base</label>
            <input className="input" type="number" min="0" value={form.salaire_base} onChange={(e) => setForm({ ...form, salaire_base: e.target.value })} />
          </div>
          <div>
            <label className="label">Notes</label>
            <textarea className="input" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <button className="btn-primary w-full" onClick={submitContrat} disabled={!form.date_debut}>
            {isRenewal ? 'Renouveler' : 'Enregistrer'}
          </button>
        </div>
      </SlideOver>

      <SlideOver open={avenantOpen} onClose={() => setAvenantOpen(false)} title="Nouvel avenant">
        <div className="space-y-3">
          <div>
            <label className="label">Type de modification</label>
            <select className="input" value={avenantForm.type_modification} onChange={(e) => setAvenantForm({ ...avenantForm, type_modification: e.target.value, nouvelle_valeur: '' })}>
              {Object.entries(AVENANT_TYPE_LABEL).map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Nouvelle valeur</label>
            {avenantForm.type_modification === 'salaire' ? (
              <input className="input" type="number" min="0" value={avenantForm.nouvelle_valeur} onChange={(e) => setAvenantForm({ ...avenantForm, nouvelle_valeur: e.target.value })} />
            ) : avenantForm.type_modification === 'duree' ? (
              <input className="input" type="date" value={avenantForm.nouvelle_valeur} onChange={(e) => setAvenantForm({ ...avenantForm, nouvelle_valeur: e.target.value })} />
            ) : avenantForm.type_modification === 'lieu' ? (
              <select className="input" value={avenantForm.nouvelle_valeur} onChange={(e) => setAvenantForm({ ...avenantForm, nouvelle_valeur: e.target.value })}>
                <option value="">Sélectionner un site</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>{s.nom}</option>
                ))}
              </select>
            ) : (
              <input className="input" value={avenantForm.nouvelle_valeur} onChange={(e) => setAvenantForm({ ...avenantForm, nouvelle_valeur: e.target.value })} />
            )}
          </div>
          <div>
            <label className="label">Date d'effet</label>
            <input className="input" type="date" value={avenantForm.date_effet} onChange={(e) => setAvenantForm({ ...avenantForm, date_effet: e.target.value })} />
          </div>
          <div>
            <label className="label">Motif</label>
            <textarea className="input" rows={2} value={avenantForm.motif} onChange={(e) => setAvenantForm({ ...avenantForm, motif: e.target.value })} />
          </div>
          <button className="btn-primary w-full" onClick={submitAvenant} disabled={!avenantForm.nouvelle_valeur || !avenantForm.date_effet}>
            Enregistrer
          </button>
        </div>
      </SlideOver>

      {editForm && (
        <SlideOver open={editOpen} onClose={() => setEditOpen(false)} title="Modifier la fiche" widthClass="max-w-2xl">
          <div className="space-y-4">
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Contact</h3>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Téléphone</label><input className="input" value={editForm.telephone} onChange={(e) => setEditForm({ ...editForm, telephone: e.target.value })} /></div>
                <div><label className="label">Téléphone 2</label><input className="input" value={editForm.telephone2} onChange={(e) => setEditForm({ ...editForm, telephone2: e.target.value })} /></div>
                <div><label className="label">E-mail</label><input className="input" type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} /></div>
                <div><label className="label">Ville</label><input className="input" value={editForm.ville} onChange={(e) => setEditForm({ ...editForm, ville: e.target.value })} /></div>
                <div className="col-span-2"><label className="label">Adresse</label><input className="input" value={editForm.adresse} onChange={(e) => setEditForm({ ...editForm, adresse: e.target.value })} /></div>
                <div><label className="label">Personne à prévenir</label><input className="input" value={editForm.personne_urgence_nom} onChange={(e) => setEditForm({ ...editForm, personne_urgence_nom: e.target.value })} /></div>
                <div><label className="label">Téléphone de cette personne</label><input className="input" value={editForm.personne_urgence_telephone} onChange={(e) => setEditForm({ ...editForm, personne_urgence_telephone: e.target.value })} /></div>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Identité</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Type de pièce</label>
                  <select className="input" value={editForm.type_piece_identite} onChange={(e) => setEditForm({ ...editForm, type_piece_identite: e.target.value })}>
                    <option value="">— Aucune —</option>
                    {Object.entries(TYPE_PIECE_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                  </select>
                </div>
                <div><label className="label">Numéro de pièce</label><input className="input" value={editForm.numero_piece_identite} onChange={(e) => setEditForm({ ...editForm, numero_piece_identite: e.target.value })} /></div>
                <div><label className="label">Date d'expiration</label><input className="input" type="date" value={editForm.date_expiration_piece} onChange={(e) => setEditForm({ ...editForm, date_expiration_piece: e.target.value })} /></div>
                <div>
                  <label className="label">Situation matrimoniale</label>
                  <select className="input" value={editForm.situation_matrimoniale} onChange={(e) => setEditForm({ ...editForm, situation_matrimoniale: e.target.value })}>
                    <option value="">— Non renseigné —</option>
                    {Object.entries(SITUATION_MATRIMONIALE_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                  </select>
                </div>
                <div><label className="label">Conjoint(e)</label><input className="input" value={editForm.conjoint_nom} onChange={(e) => setEditForm({ ...editForm, conjoint_nom: e.target.value })} /></div>
                <div><label className="label">Numéro CNSS</label><input className="input" value={editForm.numero_cnss} onChange={(e) => setEditForm({ ...editForm, numero_cnss: e.target.value })} /></div>
                <div><label className="label">Numéro IFU</label><input className="input" value={editForm.numero_ifu} onChange={(e) => setEditForm({ ...editForm, numero_ifu: e.target.value })} /></div>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Bancaire</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Mode de paiement</label>
                  <select className="input" value={editForm.mode_paiement} onChange={(e) => setEditForm({ ...editForm, mode_paiement: e.target.value })}>
                    <option value="">— Non renseigné —</option>
                    {Object.entries(MODE_PAIEMENT_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                  </select>
                </div>
                <div><label className="label">Banque</label><input className="input" value={editForm.banque} onChange={(e) => setEditForm({ ...editForm, banque: e.target.value })} /></div>
                <div className="col-span-2"><label className="label">RIB / Numéro Mobile Money</label><input className="input" value={editForm.rib_ou_mobile} onChange={(e) => setEditForm({ ...editForm, rib_ou_mobile: e.target.value })} /></div>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Compétences</h3>
              <div className="space-y-2">
                <div><label className="label">Diplômes</label><input className="input" value={editForm.diplomes} onChange={(e) => setEditForm({ ...editForm, diplomes: e.target.value })} /></div>
                <div><label className="label">Langues</label><input className="input" value={editForm.langues} onChange={(e) => setEditForm({ ...editForm, langues: e.target.value })} /></div>
                <div><label className="label">Compétences</label><input className="input" value={editForm.competences} onChange={(e) => setEditForm({ ...editForm, competences: e.target.value })} /></div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Catégorie, échelon et salaire</h3>
              <p className="mb-2 text-xs text-slate-400">Ces champs influencent la paie : la date d'effet détermine quand le changement s'applique.</p>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Catégorie</label><input className="input" value={editForm.categorie} onChange={(e) => setEditForm({ ...editForm, categorie: e.target.value })} /></div>
                <div><label className="label">Échelon</label><input className="input" value={editForm.echelon} onChange={(e) => setEditForm({ ...editForm, echelon: e.target.value })} /></div>
                <div><label className="label">Salaire de base</label><input className="input" type="number" min="0" value={editForm.salaire_base} onChange={(e) => setEditForm({ ...editForm, salaire_base: e.target.value })} /></div>
                <div><label className="label">Date d'effet</label><input className="input" type="date" value={editForm.date_effet} onChange={(e) => setEditForm({ ...editForm, date_effet: e.target.value })} /></div>
              </div>
            </div>

            <button className="btn-primary w-full" onClick={submitEdition}>Enregistrer</button>
          </div>
        </SlideOver>
      )}
    </div>
  );
}
