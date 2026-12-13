import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { moduleIcon } from '../../lib/moduleIcons.js';
import { moduleNavItems } from '../../lib/moduleNav.js';

// Navigation (Cours, Activité, Visite selon les droits) : menu latéral, voir
// lib/moduleNav.js. Ce layout redirige seulement la racine du module vers le
// premier rapport accessible.
export default function RapportsLayout() {
  const { user, can } = useAuth();
  const location = useLocation();
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/rapports').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);
  const tabs = moduleNavItems('rapports', { user, can });
  const isBareIndex = location.pathname.replace(/\/+$/, '').endsWith('/rapports');

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span className="grid h-12 w-12 place-items-center rounded-xl" style={{ backgroundColor: module?.color || '#6366f1' }}>
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">Rapports</h1>
          <p className="text-sm text-slate-500">Rapports de cours, d'activité et de visite, réunis au même endroit</p>
        </div>
      </header>

      {tabs.length === 0 ? (
        <p className="text-sm text-slate-400">Aucun rapport accessible avec votre rôle.</p>
      ) : isBareIndex ? (
        <Navigate to={tabs[0].to} replace />
      ) : (
        <Outlet />
      )}
    </div>
  );
}
