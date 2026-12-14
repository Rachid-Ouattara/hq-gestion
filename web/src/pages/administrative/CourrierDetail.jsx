import DetailSkeleton from '../../components/DetailSkeleton.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Lock, LockOpen, Printer, Reply, Send, XCircle } from 'lucide-react';
import { get, ouvrirPdf, patch, post } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useToast } from '../../lib/toast.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import AttachmentsPanel from '../../components/AttachmentsPanel.jsx';
import CircuitImputation from './CircuitImputation.jsx';
import CircuitSignature from './CircuitSignature.jsx';
import RedactionLettre from './RedactionLettre.jsx';
import { COURRIER_STATUT, COURRIER_PRIORITE } from './statusMaps.js';

const NEXT_STATUT = { nouveau: 'en_traitement', en_traitement: 'traite' };
const NEXT_LABEL = { nouveau: 'Passer en traitement', en_traitement: 'Marquer traité' };

export default function CourrierDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can, user } = useAuth();
  const estPersonnel = ['admin', 'secretaire', 'direction'].includes(user?.role);
  const toast = useToast();
  const [courrier, setCourrier] = useState(null);
  const [error, setError] = useState('');
  const [piecesVersion, setPiecesVersion] = useState(0);
  const [archives, setArchives] = useState([]);
  const [selectedArchive, setSelectedArchive] = useState('');
  const [destinataire, setDestinataire] = useState('');
  const [messageEnvoi, setMessageEnvoi] = useState('');
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const [commentaireValidation, setCommentaireValidation] = useState('');
  const [validationEnCours, setValidationEnCours] = useState(false);
  const [affectationOptions, setAffectationOptions] = useState([]);
  const [assigneSelection, setAssigneSelection] = useState('');
  const [assignationEnCours, setAssignationEnCours] = useState(false);
  const [repondreEnCours, setRepondreEnCours] = useState(false);
  const [clients, setClients] = useState([]);
  const [clientSelection, setClientSelection] = useState('');
  const [clientEnCours, setClientEnCours] = useState(false);

  const canUpdate = can('administrative', 'update');
  const canValidate = can('administrative', 'validate');

  const load = useCallback(() => {
    get(`/administrative/courrier/${id}`).then((c) => {
      setCourrier(c);
      setAssigneSelection(c.assigne_a || '');
      setClientSelection(c.client_id || '');
      setDestinataire((prev) => prev || c.client_email || '');
    }).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { get('/administrative/archives?statut=ouvert').then(setArchives).catch(() => {}); }, []);
  useEffect(() => {
    if (!canUpdate) return;
    get('/administrative/courrier/affectation-options').then(setAffectationOptions).catch(() => {});
  }, [canUpdate]);
  useEffect(() => {
    if (!canUpdate || courrier?.sens !== 'sortant') return;
    get('/commercial/clients?is_active=true').then(setClients).catch(() => {});
  }, [canUpdate, courrier?.sens]);

  const avancer = async () => {
    try {
      await post(`/administrative/courrier/${id}/statut`, { statut: NEXT_STATUT[courrier.statut] });
      toast.success('Mis à jour');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const imprimerAccuse = async () => {
    try {
      await ouvrirPdf(`/administrative/courrier/${id}/accuse-reception`, `accuse-reception-${courrier.numero}.pdf`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const basculerConfidentiel = async () => {
    try {
      await patch(`/administrative/courrier/${id}`, { confidentiel: !courrier.confidentiel });
      toast.success(courrier.confidentiel ? 'Confidentialité levée' : 'Courrier marqué confidentiel');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const archiver = async () => {
    if (!selectedArchive) {
      toast.error("Choisissez d'abord un dossier d'archive.");
      return;
    }
    try {
      await post(`/administrative/courrier/${id}/archiver`, { archive_id: selectedArchive });
      toast.success('Archivé');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const envoyer = async () => {
    setEnvoiEnCours(true);
    try {
      const res = await post(`/administrative/courrier/${id}/envoyer`, { destinataire, message: messageEnvoi });
      toast.success(`Envoyé à ${destinataire}${res.pieces_jointes ? ` (${res.pieces_jointes} pièce(s) jointe(s))` : ''}`);
      setDestinataire('');
      setMessageEnvoi('');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setEnvoiEnCours(false);
    }
  };

  const soumettreValidation = async () => {
    try {
      await post(`/administrative/courrier/${id}/soumettre-validation`, {});
      toast.success('Soumis à validation');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const deciderValidation = async (decision) => {
    setValidationEnCours(true);
    try {
      await post(`/administrative/courrier/${id}/decider-validation`, { decision, commentaire: commentaireValidation });
      toast.success(decision === 'validee' ? 'Courrier validé' : 'Courrier refusé');
      setCommentaireValidation('');
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setValidationEnCours(false);
    }
  };

  const assigner = async () => {
    setAssignationEnCours(true);
    try {
      await post(`/administrative/courrier/${id}/assigner`, { assigne_a: assigneSelection || null });
      toast.success('Assignation mise à jour');
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setAssignationEnCours(false);
    }
  };

  const lierClient = async () => {
    if (!clientSelection) return;
    setClientEnCours(true);
    try {
      await patch(`/administrative/courrier/${id}`, { client_id: clientSelection });
      const client = clients.find((c) => c.id === clientSelection);
      if (client?.email) setDestinataire(client.email);
      toast.success('Client lié');
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setClientEnCours(false);
    }
  };

  const repondre = async () => {
    setRepondreEnCours(true);
    try {
      const nouveau = await post(`/administrative/courrier/${id}/repondre`, {});
      toast.success('Réponse créée');
      navigate(`/modules/administrative/courrier/${nouveau.id}`);
    } catch (e) {
      toast.error(e.message);
      setRepondreEnCours(false);
    }
  };

  if (!courrier) return error ? <p className="text-slate-500">{error}</p> : <DetailSkeleton />;

  const backTo = courrier.sens === 'entrant' ? 'courrier-entrant' : 'courrier-sortant';

  return (
    <div>
      <button
        onClick={() => navigate(estPersonnel ? `/modules/administrative/${backTo}` : '/modules/rh/mes-courriers')}
        className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-hq-blue"
      >
        <ArrowLeft size={16} /> {estPersonnel ? `Retour au courrier ${courrier.sens === 'entrant' ? 'entrant' : 'sortant'}` : 'Retour à mes courriers'}
      </button>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-hq-blue">{courrier.objet}</h1>
            <StatusBadge status={courrier.statut} map={COURRIER_STATUT} />
            {courrier.confidentiel && (
              <span className="inline-flex items-center gap-1 rounded-full bg-hq-orange/15 px-2 py-0.5 text-xs font-medium text-hq-orange-dark">
                <Lock size={12} /> Confidentiel
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500">{courrier.numero} · {courrier.correspondant}</p>
        </div>
        {canUpdate && (
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-ghost"
              onClick={basculerConfidentiel}
              title={courrier.confidentiel ? 'Rendre ce courrier visible par tout le personnel administratif' : 'Réserver ce courrier à la Direction et aux personnes concernées'}
            >
              {courrier.confidentiel ? <LockOpen size={16} /> : <Lock size={16} />}
              {courrier.confidentiel ? 'Lever la confidentialité' : 'Rendre confidentiel'}
            </button>
            {courrier.sens === 'entrant' && estPersonnel && (
              <button className="btn-ghost" onClick={imprimerAccuse} title="Reçu à remettre à la personne qui a déposé le courrier">
                <Printer size={16} /> Accusé de réception
              </button>
            )}
            {courrier.sens === 'entrant' && (
              <button className="btn-ghost" onClick={repondre} disabled={repondreEnCours}>
                <Reply size={16} /> {repondreEnCours ? 'Création…' : 'Répondre'}
              </button>
            )}
            {NEXT_STATUT[courrier.statut] && (
              <button className="btn-primary" onClick={avancer}>{NEXT_LABEL[courrier.statut]}</button>
            )}
          </div>
        )}
      </header>

      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      <section className="card mb-6 p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Informations</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-slate-400">Date</dt><dd className="text-slate-700">{new Date(courrier.date_courrier).toLocaleDateString('fr-FR')}</dd></div>
          <div><dt className="text-slate-400">Mode de transmission</dt><dd className="text-slate-700">{courrier.mode_transmission || '—'}</dd></div>
          <div><dt className="text-slate-400">Priorité</dt><dd><StatusBadge status={courrier.priorite} map={COURRIER_PRIORITE} /></dd></div>
          <div>
            <dt className="text-slate-400">Échéance de traitement</dt>
            <dd className="text-slate-700">
              {courrier.date_echeance ? new Date(courrier.date_echeance).toLocaleDateString('fr-FR') : '—'}
              {courrier.jours_retard > 0 && (
                <span className="ml-2 whitespace-nowrap rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
                  En retard · {courrier.jours_retard} j
                </span>
              )}
            </dd>
          </div>
          <div><dt className="text-slate-400">Assigné à</dt><dd className="text-slate-700">{courrier.assigne_a_nom || '—'}</dd></div>
          <div><dt className="text-slate-400">Traité par</dt><dd className="text-slate-700">{courrier.traite_par_nom || '—'}</dd></div>
          {courrier.sens === 'sortant' && (
            <div><dt className="text-slate-400">Client</dt><dd className="text-slate-700">{courrier.client_nom || '—'}</dd></div>
          )}
          {courrier.archive_libelle && (
            <div><dt className="text-slate-400">Dossier d'archive</dt><dd className="text-slate-700">{courrier.archive_libelle}</dd></div>
          )}
          {courrier.sens === 'sortant' && courrier.reponse_a && (
            <div>
              <dt className="text-slate-400">En réponse à</dt>
              <dd>
                <button
                  className="text-hq-blue hover:underline"
                  onClick={() => navigate(`/modules/administrative/courrier/${courrier.reponse_a}`)}
                >
                  {courrier.reponse_a_numero} — {courrier.reponse_a_objet}
                </button>
              </dd>
            </div>
          )}
        </dl>
        {courrier.observations && <p className="mt-3 text-sm text-slate-600">{courrier.observations}</p>}
      </section>

      <CircuitImputation courrier={courrier} onChange={load} />

      {courrier.sens === 'sortant' && (
        <RedactionLettre courrier={courrier} onChange={load} onLettreJointe={() => setPiecesVersion((v) => v + 1)} />
      )}

      {canUpdate && (
        <section className="card mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Assigner</h2>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[16rem]">
              <label className="label">Responsable</label>
              <select className="input" value={assigneSelection} onChange={(e) => setAssigneSelection(e.target.value)}>
                <option value="">Non assigné</option>
                {affectationOptions.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
            </div>
            <button className="btn-ghost" onClick={assigner} disabled={assignationEnCours}>Enregistrer</button>
          </div>
        </section>
      )}

      {courrier.statut !== 'archive' && canUpdate && (
        <section className="card mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Archiver</h2>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[16rem]">
              <label className="label">Dossier d'archive</label>
              <select className="input" value={selectedArchive} onChange={(e) => setSelectedArchive(e.target.value)}>
                <option value="">Sélectionner…</option>
                {archives.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.libelle}</option>)}
              </select>
            </div>
            <button className="btn-ghost" onClick={archiver} disabled={archives.length === 0}>Archiver</button>
          </div>
          {archives.length === 0 && <p className="mt-2 text-xs text-slate-400">Aucun dossier d'archive ouvert — créez-en un dans l'onglet Classement & Archivage.</p>}
        </section>
      )}

      {courrier.sens === 'sortant' && (canUpdate || canValidate) && (
        <section className="card mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Validation avant envoi</h2>

          <div className="mb-4 border-b border-slate-100 pb-4">
            <CircuitSignature
              entityType="courrier"
              entityId={id}
              peutLancer={!!courrier.lettre_corps?.trim() && (!courrier.validation_statut || courrier.validation_statut === 'rejetee')}
              raisonBlocage={courrier.validation_statut === 'en_attente' || courrier.validation_statut === 'validee' ? null : 'Rédigez la lettre ci-dessus pour pouvoir la faire viser et signer au parapheur.'}
              onChange={() => { load(); setPiecesVersion((v) => v + 1); }}
            />
          </div>

          {(!courrier.validation_statut || courrier.validation_statut === 'rejetee') && (
            <div>
              {courrier.validation_statut === 'rejetee' && (
                <div className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  <p className="flex items-center gap-1.5 font-medium"><XCircle size={16} /> Refusé{courrier.valide_par_nom ? ` par ${courrier.valide_par_nom}` : ''}</p>
                  {courrier.validation_commentaire && <p className="mt-1 text-red-600">{courrier.validation_commentaire}</p>}
                </div>
              )}
              {canUpdate && (
                <button className="btn-ghost" onClick={soumettreValidation}>Ou : validation simple par la Direction</button>
              )}
            </div>
          )}

          {courrier.validation_statut === 'en_attente' && courrier.parapheur_statut !== 'en_cours' && (
            <div>
              <p className="mb-3 text-sm text-slate-500">En attente de validation par la Direction.</p>
              {canValidate && (
                <div className="space-y-3">
                  <div>
                    <label className="label">Commentaire (optionnel, surtout utile en cas de refus)</label>
                    <textarea
                      className="input"
                      rows={2}
                      value={commentaireValidation}
                      onChange={(e) => setCommentaireValidation(e.target.value)}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      className="btn bg-emerald-600 text-white hover:bg-emerald-700"
                      onClick={() => deciderValidation('validee')}
                      disabled={validationEnCours}
                    >
                      <CheckCircle2 size={16} /> Valider
                    </button>
                    <button className="btn-ghost" onClick={() => deciderValidation('rejetee')} disabled={validationEnCours}>
                      <XCircle size={16} /> Rejeter
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {courrier.validation_statut === 'validee' && (
            <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700">
              <CheckCircle2 size={16} /> Validé{courrier.valide_par_nom ? ` par ${courrier.valide_par_nom}` : ''} — prêt à être envoyé.
            </p>
          )}
        </section>
      )}

      {courrier.sens === 'sortant' && courrier.validation_statut === 'validee' && canUpdate && (
        <section className="card mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Envoyer par e-mail</h2>
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-3">
              <div className="min-w-[14rem] flex-1">
                <label className="label">Client</label>
                <select className="input" value={clientSelection} onChange={(e) => setClientSelection(e.target.value)}>
                  <option value="">Sélectionner…</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
                </select>
              </div>
              <button className="btn-ghost" onClick={lierClient} disabled={!clientSelection || clientEnCours}>
                {clientEnCours ? 'Liaison…' : 'Lier et pré-remplir l\'e-mail'}
              </button>
            </div>
            <div>
              <label className="label">Destinataire</label>
              <input
                className="input"
                type="email"
                placeholder="destinataire@exemple.com"
                value={destinataire}
                onChange={(e) => setDestinataire(e.target.value)}
              />
              {courrier.client_nom && courrier.client_email && destinataire === courrier.client_email && (
                <p className="mt-1 text-xs text-slate-400">Pré-rempli depuis la fiche client « {courrier.client_nom} » — modifiable.</p>
              )}
            </div>
            <div>
              <label className="label">Message (optionnel)</label>
              <textarea
                className="input"
                rows={3}
                placeholder="Veuillez trouver ci-joint le courrier mentionné en objet."
                value={messageEnvoi}
                onChange={(e) => setMessageEnvoi(e.target.value)}
              />
            </div>
            <button className="btn-primary" onClick={envoyer} disabled={envoiEnCours || !destinataire.trim()}>
              <Send size={16} /> {envoiEnCours ? 'Envoi…' : 'Envoyer'}
            </button>
            <p className="text-xs text-slate-400">Les pièces jointes du courrier ci-dessous sont automatiquement incluses en annexe.</p>
          </div>
        </section>
      )}

      <AttachmentsPanel key={piecesVersion} moduleCode="administrative" entityType="courrier" entityId={id} canDelete={estPersonnel} />
    </div>
  );
}
