import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { moduleIcon } from '../../lib/moduleIcons.js';

export default function AchatsLayout() {
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/achats').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span
          className="grid h-12 w-12 place-items-center rounded-xl"
          style={{ backgroundColor: module?.color || '#7b4b9e' }}
        >
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">Gestion des Achats</h1>
          <p className="text-sm text-slate-500">Demandes, fournisseurs, commandes, réceptions et paiements</p>
        </div>
      </header>

      <Outlet />
    </div>
  );
}
