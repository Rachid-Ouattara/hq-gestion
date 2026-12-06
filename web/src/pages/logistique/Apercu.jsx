import { useEffect, useState } from 'react';
import { Globe2, Package, Wrench } from 'lucide-react';
import { get } from '../../lib/api.js';
import { useToast } from '../../lib/toast.jsx';
import StatCard from '../../components/StatCard.jsx';
import { EQUIPEMENT_ETAT } from '../formation/statusMaps.js';

export default function Apercu() {
  const toast = useToast();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    get('/logistique/equipements/stats').then(setStats).catch((e) => toast.error(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!stats) return null;

  const total = stats.par_etat.reduce((sum, e) => sum + e.n, 0);
  const enPanne = stats.par_etat.find((e) => e.etat === 'en_panne')?.n || 0;

  return (
    <div>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Équipements déployés" Icon={Package} value={total} />
        <StatCard label="Pays couverts" Icon={Globe2} value={stats.par_pays.length} />
        <StatCard label="En panne / à réparer" Icon={Wrench} value={enPanne} accent={enPanne > 0} />
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Répartition par pays</h2>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {stats.par_pays.map((p) => (
                <tr key={p.pays}>
                  <td className="py-2 text-slate-700">{p.pays}</td>
                  <td className="py-2 text-right font-medium text-hq-blue">{p.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {stats.par_pays.length === 0 && <p className="py-4 text-center text-sm text-slate-400">Aucune donnée.</p>}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Répartition par état</h2>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {stats.par_etat.map((e) => (
                <tr key={e.etat}>
                  <td className="py-2 text-slate-700">{EQUIPEMENT_ETAT[e.etat]?.label || e.etat}</td>
                  <td className="py-2 text-right font-medium text-hq-blue">{e.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {stats.par_etat.length === 0 && <p className="py-4 text-center text-sm text-slate-400">Aucune donnée.</p>}
        </section>
      </div>
    </div>
  );
}
