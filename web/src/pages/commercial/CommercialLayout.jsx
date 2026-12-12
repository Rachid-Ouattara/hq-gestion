import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { moduleIcon } from '../../lib/moduleIcons.js';

export default function CommercialLayout() {
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/commercial').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span
          className="grid h-12 w-12 place-items-center rounded-xl"
          style={{ backgroundColor: module?.color || '#3a7bd5' }}
        >
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">Gestion Commerciale</h1>
          <p className="text-sm text-slate-500">Clients, pro forma, commandes, facturation et encaissements</p>
        </div>
      </header>

      <Outlet />
    </div>
  );
}
