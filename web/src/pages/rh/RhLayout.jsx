import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { moduleIcon } from '../../lib/moduleIcons.js';

// Groupes de navigation du staff RH : regroupe les onglets plats précédents
// par thème pour réduire l'encombrement de la barre, sans renommer aucune
// route — NotificationBell.jsx s'appuie sur ces mêmes chemins.
const STAFF_GROUPS = [
  { to: '.', label: 'Aperçu', end: true },
  { to: 'organisation', label: 'Organisation' },
  {
    label: 'Personnel',
    children: [
      { to: 'employes', label: 'Employés' },
      { to: 'mon-equipe', label: 'Mon équipe', requiresEquipe: true },
    ],
  },
  {
    label: 'Congés & présences',
    children: [
      { to: 'conges', label: 'Congés' },
      { to: 'presences', label: 'Présences' },
    ],
  },
  {
    label: 'Recrutement',
    children: [
      { to: 'recrutement', label: 'Postes' },
      { to: 'candidats', label: 'Candidats' },
    ],
  },
  { to: 'paies', label: 'Paie & Rémunérations', requires: 'rh_paie' },
  {
    label: 'Évaluations & Formation',
    children: [
      { to: 'evaluations', label: 'Évaluations' },
      { to: 'formations', label: 'Formation' },
    ],
  },
];

const SELF_TABS = [
  { to: 'mon-dossier', label: 'Mon dossier' },
  { to: 'conges', label: 'Mes congés' },
  { to: 'mes-courriers', label: 'Mes courriers' },
  { to: 'mes-notes', label: 'Mes notes de service' },
  { to: 'rapports-activite', label: "Mes rapports d'activité" },
];

const tabClass = (isActive) =>
  `whitespace-nowrap border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
    isActive ? 'border-hq-orange text-hq-blue' : 'border-transparent text-slate-500 hover:text-slate-700'
  }`;

const pillClass = ({ isActive }) =>
  `whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-hq-blue text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
  }`;

export default function RhLayout() {
  const { user, can } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [module, setModule] = useState(null);
  const [aUneEquipe, setAUneEquipe] = useState(false);

  useEffect(() => {
    get('/modules/rh').then(setModule).catch(() => {});
  }, []);

  useEffect(() => {
    get('/rh/employes/mon-equipe').then((rows) => setAUneEquipe(rows.length > 0)).catch(() => {});
  }, []);

  const Icon = moduleIcon(module?.icon);
  const isSelfService = ['formateur', 'employe'].includes(user?.role);

  const groups = STAFF_GROUPS
    .filter((g) => !g.requires || can(g.requires, 'read'))
    .map((g) => (g.children ? { ...g, children: g.children.filter((c) => !c.requiresEquipe || aUneEquipe) } : g));

  const currentSegment = location.pathname.replace(/\/modules\/rh\/?/, '').split('/')[0] || '';
  const activeGroupIndex = groups.findIndex((g) =>
    g.children ? g.children.some((c) => c.to === currentSegment) : g.end ? currentSegment === '' : g.to === currentSegment
  );
  const activeGroup = groups[activeGroupIndex];

  return (
    <div>
      <header className="mb-6 flex items-center gap-4">
        <span
          className="grid h-12 w-12 place-items-center rounded-xl"
          style={{ backgroundColor: module?.color || '#4a9d5b' }}
        >
          <Icon size={24} className="text-white" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-hq-blue">
            {isSelfService ? 'Mon dossier' : 'Ressources Humaines'}
          </h1>
          <p className="text-sm text-slate-500">
            {isSelfService ? 'Vos informations, congés, courrier et rapports' : 'Personnel, congés, paie, évaluations et formation'}
          </p>
        </div>
      </header>

      {isSelfService ? (
        <nav className="mb-6 flex gap-6 overflow-x-auto border-b border-slate-200">
          {SELF_TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => tabClass(isActive)}>
              {t.label}
            </NavLink>
          ))}
        </nav>
      ) : (
        <>
          <nav className="flex gap-6 overflow-x-auto border-b border-slate-200">
            {groups.map((g, i) => (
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
        </>
      )}

      {isSelfService && location.pathname.replace(/\/+$/, '').endsWith('/rh') ? (
        <Navigate to="mon-dossier" replace />
      ) : (
        <Outlet />
      )}
    </div>
  );
}
