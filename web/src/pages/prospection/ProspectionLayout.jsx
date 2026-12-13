import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { moduleIcon } from '../../lib/moduleIcons.js';

export default function ProspectionLayout() {
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/prospection').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span
          className="grid h-12 w-12 place-items-center rounded-xl"
          style={{ backgroundColor: module?.color || '#b8860b' }}
        >
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">Prospection & Écoles Cibles</h1>
          <p className="text-sm text-slate-500">Campagnes, groupes terrain et écoles ciblées</p>
        </div>
      </header>

      <Outlet />
    </div>
  );
}
