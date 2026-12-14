import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { moduleIcon } from '../../lib/moduleIcons.js';
import { moduleVisible } from '../../lib/moduleNav.js';

// Navigation du module (Courrier entrant/sortant, Archivage, Documents,
// Agenda, Notes) : menu latéral, voir lib/moduleNav.js.
export default function AdministrativeLayout() {
  const { user } = useAuth();
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/administrative').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);
  // Employé ou formateur arrivé ici depuis son espace (fiche d'un courrier,
  // d'une note, d'une réunion) : le module ne figure pas dans son menu.
  const libreService = !moduleVisible('administrative', user);

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span
          className="grid h-12 w-12 place-items-center rounded-xl"
          style={{ backgroundColor: module?.color || '#2456a6' }}
        >
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">{libreService ? 'Mon espace' : 'Gestion Administrative'}</h1>
          <p className="text-sm text-slate-500">
            {libreService ? 'Courriers, notes de service, réunions et attestations' : 'Courrier, classement, documents, agenda et notes de service'}
          </p>
        </div>
      </header>

      <Outlet />
    </div>
  );
}
