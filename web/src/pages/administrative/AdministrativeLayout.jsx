import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { moduleIcon } from '../../lib/moduleIcons.js';

// Groupes de navigation du module administratif : regroupe les onglets plats
// précédents par thème pour réduire l'encombrement de la barre, sans renommer
// aucune route — NotificationBell.jsx s'appuie sur ces mêmes chemins. Le
// groupe « Courrier » reste actif sur la fiche détail partagée
// (/modules/administrative/courrier/:id), qui ne correspond à aucun de ses
// enfants : `detailSegments` couvre ce cas.
const ADMIN_GROUPS = [
  { to: '.', label: 'Aperçu', end: true },
  {
    label: 'Courrier',
    children: [
      { to: 'courrier-entrant', label: 'Entrant' },
      { to: 'courrier-sortant', label: 'Sortant' },
    ],
    detailSegments: ['courrier'],
  },
  { to: 'archives', label: 'Classement & Archivage' },
  { to: 'documents', label: 'Documents administratifs' },
  { to: 'agenda', label: 'Agenda & Rendez-vous' },
  { to: 'notes', label: 'Notes & Mémos' },
];

const tabClass = (isActive) =>
  `whitespace-nowrap border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
    isActive ? 'border-hq-orange text-hq-blue' : 'border-transparent text-slate-500 hover:text-slate-700'
  }`;

const pillClass = ({ isActive }) =>
  `whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-hq-blue text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
  }`;

export default function AdministrativeLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [module, setModule] = useState(null);

  useEffect(() => {
    get('/modules/administrative').then(setModule).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);

  const currentSegment = location.pathname.replace(/\/modules\/administrative\/?/, '').split('/')[0] || '';
  const activeGroupIndex = ADMIN_GROUPS.findIndex((g) =>
    g.children
      ? g.children.some((c) => c.to === currentSegment) || g.detailSegments?.includes(currentSegment)
      : g.end
        ? currentSegment === ''
        : g.to === currentSegment
  );
  const activeGroup = ADMIN_GROUPS[activeGroupIndex];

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

      <nav className="flex gap-6 overflow-x-auto border-b border-slate-200">
        {ADMIN_GROUPS.map((g, i) => (
          <button
            key={g.label}
            type="button"
            onClick={() => navigate(g.children ? g.children[0].to : g.to)}
            className={tabClass(i === activeGroupIndex)}
          >
            {g.label}
          </button>
        ))}
      </nav>
      {activeGroup?.children ? (
        <div className="mb-6 mt-3 flex gap-2 overflow-x-auto pb-1">
          {activeGroup.children.map((c) => (
            <NavLink key={c.to} to={c.to} className={pillClass}>
              {c.label}
            </NavLink>
          ))}
        </div>
      ) : (
        <div className="mb-6" />
      )}

      <Outlet />
    </div>
  );
}
