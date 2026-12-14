import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, CalendarDays, Archive, FileText, AlarmClock, Timer, Target, Stamp } from 'lucide-react';
import ModuleOverview from '../../components/ModuleOverview.jsx';
import StatCard from '../../components/StatCard.jsx';
import BarChart from '../../components/charts/BarChart.jsx';
import { get } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';

const METRICS = [
  { key: 'courriers_a_traiter', label: 'Courriers à traiter', Icon: Mail, format: 'count' },
  { key: 'courriers_en_retard', label: 'Courriers en retard', Icon: AlarmClock, format: 'count' },
  { key: 'rendez_vous_a_venir', label: 'Rendez-vous à venir', Icon: CalendarDays, format: 'count' },
  { key: 'dossiers_ouverts', label: "Dossiers d'archive ouverts", Icon: Archive, format: 'count' },
  { key: 'documents_actifs', label: 'Documents actifs', Icon: FileText, format: 'count' },
];

const COULEUR_ENTRANT = '#3a7bd5';
const COULEUR_SORTANT = '#F5931D';
const jours = (v) => (v == null ? '—' : `${v.toLocaleString('fr-FR')} j`);
const libelleMois = (iso) => new Date(iso).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });

/** Liste classée avec une barre proportionnelle (retards par personne / service). */
function Classement({ titre, lignes, vide }) {
  const max = Math.max(1, ...lignes.map((l) => l.n));
  return (
    <section className="card p-5">
      <h3 className="mb-3 text-sm font-semibold text-slate-700">{titre}</h3>
      {lignes.length === 0 ? (
        <p className="text-sm text-slate-400">{vide}</p>
      ) : (
        <ul className="space-y-2.5">
          {lignes.map((l) => (
            <li key={l.cle} className="text-sm">
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <span className="truncate text-slate-700">{l.libelle}{l.detail && <span className="ml-1 text-xs text-slate-400">· {l.detail}</span>}</span>
                <span className="shrink-0 text-xs text-slate-500"><span className="font-semibold text-slate-700">{l.n}</span> · plus ancien {l.plus_ancien_jours} j</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100">
                <div className="h-2 rounded-full bg-red-400" style={{ width: `${(l.n / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function IndicateursCourrier() {
  const [mois, setMois] = useState(12);
  const [data, setData] = useState(null);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    // Ignore la réponse d'une période précédente arrivée après la nouvelle.
    let actuel = true;
    get(`/administrative/kpi/courrier?mois=${mois}`)
      .then((d) => { if (actuel) setData(d); })
      .catch((e) => { if (actuel) setErreur(e.message); });
    return () => { actuel = false; };
  }, [mois]);

  if (erreur) return <p className="mt-6 text-sm text-red-600">{erreur}</p>;

  const barres = (data?.volume_par_mois || []).map((m) => ({
    x: m.mois,
    segments: [
      { key: 'entrants', label: 'Entrants', color: COULEUR_ENTRANT, value: m.entrants },
      { key: 'sortants', label: 'Sortants', color: COULEUR_SORTANT, value: m.sortants },
    ],
  }));
  const delais = (data?.volume_par_mois || []).filter((m) => m.delai_moyen != null);

  return (
    <div className="mt-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-700">Pilotage du courrier</h2>
        <select className="input w-auto" value={mois} onChange={(e) => setMois(Number(e.target.value))} aria-label="Période">
          <option value={3}>3 derniers mois</option>
          <option value={6}>6 derniers mois</option>
          <option value={12}>12 derniers mois</option>
          <option value={24}>24 derniers mois</option>
        </select>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Délai moyen de traitement" Icon={Timer} value={data ? jours(data.delai.moyen_jours) : undefined} />
        <StatCard label="Délai médian" Icon={Timer} value={data ? jours(data.delai.median_jours) : undefined} />
        <StatCard
          label="Traités dans les délais"
          Icon={Target}
          value={data ? (data.delai.dans_les_delais_pct == null ? '—' : `${data.delai.dans_les_delais_pct} %`) : undefined}
        />
        <StatCard label="En attente au parapheur" Icon={Stamp} accent value={data ? String(data.parapheur.en_attente) : undefined} />
      </div>
      {data && (
        <p className="mt-2 text-xs text-slate-400">
          Courriers entrants terminés sur la période : {data.delai.nb_traites}
          {data.delai.nb_avec_echeance ? ` (dont ${data.delai.nb_avec_echeance} avec échéance)` : ''}.
          Délai = de l’enregistrement au passage « traité » ou à l’archivage.
          {data.parapheur.signes ? ` Signature au parapheur : ${jours(data.parapheur.delai_signature_jours)} en moyenne (${data.parapheur.signes} document${data.parapheur.signes > 1 ? 's' : ''}).` : ''}
        </p>
      )}

      <section className="card mt-6 p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-700">Volume de courrier par mois</h3>
          <div className="flex gap-3 text-xs text-slate-600">
            <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COULEUR_ENTRANT }} />Entrants</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COULEUR_SORTANT }} />Sortants</span>
          </div>
        </div>
        {data && <BarChart data={barres} formatLabel={libelleMois} emptyLabel="Aucun courrier enregistré sur cette période." />}
        {delais.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="text-xs text-slate-500">
              <tbody>
                <tr>
                  <th className="pr-3 text-left font-medium">Délai moyen</th>
                  {delais.map((m) => <td key={m.mois} className="px-2 text-center">{libelleMois(m.mois)}<br /><span className="font-semibold text-slate-700">{jours(m.delai_moyen)}</span></td>)}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {data && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <Classement
            titre={`Courriers en retard par personne (${data.en_retard_total})`}
            vide="Aucun courrier en retard."
            lignes={[
              ...data.retards_par_personne.map((r) => ({ cle: r.user_id, libelle: r.nom, detail: r.service, n: r.n, plus_ancien_jours: r.plus_ancien_jours })),
              ...(data.non_attribues ? [{ cle: 'non', libelle: 'Non attribués', n: data.non_attribues, plus_ancien_jours: Math.max(0, ...data.retards_par_service.filter((s) => s.service === 'Non attribué').map((s) => s.plus_ancien_jours)) }] : []),
            ]}
          />
          <Classement
            titre="Courriers en retard par service"
            vide="Aucun courrier en retard."
            lignes={data.retards_par_service.map((s) => ({ cle: s.entite_id || s.service, libelle: s.service, n: s.n, plus_ancien_jours: s.plus_ancien_jours }))}
          />
        </div>
      )}
      {data?.en_retard_total > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          Voir la liste : <Link className="text-hq-blue hover:underline" to="/modules/administrative/courrier-entrant">courrier entrant</Link>.
        </p>
      )}
    </div>
  );
}

export default function AdministrativeApercu() {
  const { can } = useAuth();
  const pilotage = can('administrative', 'update') || can('administrative', 'validate');
  return (
    <div>
      <ModuleOverview moduleCode="administrative" metrics={METRICS} />
      {pilotage && <IndicateursCourrier />}
    </div>
  );
}
