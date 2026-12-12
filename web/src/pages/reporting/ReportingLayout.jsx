import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { moduleIcon } from '../../lib/moduleIcons.js';

// Navigation (Aperçu, Journal d'audit pour l'admin) : menu latéral, voir lib/moduleNav.js.
export default function ReportingLayout() {
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/reporting').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span className="grid h-12 w-12 place-items-center rounded-xl" style={{ backgroundColor: module?.color || '#5ca95c' }}>
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">Tableaux de bord & Reporting</h1>
          <p className="text-sm text-slate-500">Indicateurs clés, tendances inter-modules et journal d'audit</p>
        </div>
      </header>

      <Outlet />
    </div>
  );
}
