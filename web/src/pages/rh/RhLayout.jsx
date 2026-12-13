import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { moduleIcon } from '../../lib/moduleIcons.js';

// Navigation du module (groupes Personnel, Congés & présences, Recrutement…
// pour le staff ; Mon dossier, Mes congés… en libre-service) : menu latéral,
// voir lib/moduleNav.js.
export default function RhLayout() {
  const { user } = useAuth();
  const location = useLocation();
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/rh').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);
  const isSelfService = ['formateur', 'employe'].includes(user?.role);

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span
          className="grid h-12 w-12 place-items-center rounded-xl"
          style={{ backgroundColor: module?.color || '#4a9d5b' }}
        >
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">
            {isSelfService ? 'Mon dossier' : 'Ressources Humaines'}
          </h1>
          <p className="text-sm text-slate-500">
            {isSelfService ? 'Vos informations, congés, courrier et rapports' : 'Personnel, congés, paie, évaluations et formation'}
          </p>
        </div>
      </header>

      {isSelfService && location.pathname.replace(/\/+$/, '').endsWith('/rh') ? (
        <Navigate to="mon-dossier" replace />
      ) : (
        <Outlet />
      )}
    </div>
  );
}
