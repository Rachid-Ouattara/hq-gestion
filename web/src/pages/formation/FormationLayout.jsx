import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { moduleIcon } from '../../lib/moduleIcons.js';

// La navigation du module (Écoles, Planning… ou Mon planning / Mes rapports
// pour un formateur) est dans le menu latéral : voir lib/moduleNav.js.
export default function FormationLayout() {
  const { user } = useAuth();
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/formation').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);
  const isFormateur = user?.role === 'formateur';

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span
          className="grid h-12 w-12 place-items-center rounded-xl"
          style={{ backgroundColor: module?.color || '#d1495b' }}
        >
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">
            {isFormateur ? 'Mon espace formateur' : 'Formation & Écoles Partenaires'}
          </h1>
          <p className="text-sm text-slate-500">
            {isFormateur ? 'Votre planning et vos rapports de cours' : 'Écoles partenaires (camps et maintenance inclus) et planning des formateurs'}
          </p>
        </div>
      </header>

      <Outlet />
    </div>
  );
}
