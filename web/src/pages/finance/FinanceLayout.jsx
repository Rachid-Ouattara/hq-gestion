import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { moduleIcon } from '../../lib/moduleIcons.js';

export default function FinanceLayout() {
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/finance').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span
          className="grid h-12 w-12 place-items-center rounded-xl"
          style={{ backgroundColor: module?.color || '#2a9d8f' }}
        >
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">Gestion Financière</h1>
          <p className="text-sm text-slate-500">Comptabilité, recettes, dépenses, budgets et rapports</p>
        </div>
      </header>

      <Outlet />
    </div>
  );
}
