import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { moduleIcon } from '../../lib/moduleIcons.js';

// Navigation du module (Courrier entrant/sortant, Archivage, Documents,
// Agenda, Notes) : menu latéral, voir lib/moduleNav.js.
export default function AdministrativeLayout() {
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/administrative').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);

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
          <h1 className="text-2xl font-semibold text-hq-blue">Gestion Administrative</h1>
          <p className="text-sm text-slate-500">Courrier, classement, documents, agenda et notes de service</p>
        </div>
      </header>

      <Outlet />
    </div>
  );
}
