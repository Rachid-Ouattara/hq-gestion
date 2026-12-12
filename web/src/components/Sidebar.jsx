import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Building2, ChevronRight, LayoutDashboard, ShieldCheck, UserCog, LogOut, X } from 'lucide-react';
import { get } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { moduleIcon } from '../lib/moduleIcons.js';
import { moduleItemPath, moduleNavItems } from '../lib/moduleNav.js';
import NotificationBell from './NotificationBell.jsx';
import GlobalSearch from './GlobalSearch.jsx';

const topLinkClass = ({ isActive }) =>
  `flex items-center gap-3 rounded-lg border-l-2 px-3 py-2 text-sm transition-colors ${
    isActive
      ? 'border-hq-orange bg-white/15 text-white'
      : 'border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
  }`;

const subLinkClass = ({ isActive }) =>
  `relative block rounded-md py-1.5 pl-3 pr-2 text-[13px] leading-snug transition-colors ${
    isActive
      ? 'bg-white/10 font-medium text-white before:absolute before:-left-[9px] before:top-1/2 before:h-4 before:w-0.5 before:-translate-y-1/2 before:rounded-full before:bg-hq-orange'
      : 'text-slate-400 hover:bg-white/5 hover:text-white'
  }`;

/** Code du module de la route courante (`/modules/<code>/…`), ou null. */
function moduleFromPath(pathname) {
  const m = pathname.match(/^\/modules\/([^/]+)/);
  return m ? m[1] : null;
}

function SubNav({ code, items, segment }) {
  return (
    <ul className="ml-[22px] mt-1 space-y-0.5 border-l border-white/10 pb-1 pl-2">
      {items.map((item) =>
        item.children ? (
          item.children.length > 0 && (
            <li key={item.label} className="pt-1.5">
              <p
                className={`px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                  item.activeAlso?.includes(segment) ? 'text-hq-orange' : 'text-slate-500'
                }`}
              >
                {item.label}
              </p>
              <ul className="space-y-0.5">
                {item.children.map((c) => (
                  <li key={c.to}>
                    <NavLink to={moduleItemPath(code, c)} end={c.end} className={subLinkClass}>
                      {c.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </li>
          )
        ) : (
          <li key={item.to || 'apercu'}>
            <NavLink to={moduleItemPath(code, item)} end={item.end} className={subLinkClass}>
              {item.label}
            </NavLink>
          </li>
        )
      )}
    </ul>
  );
}

export default function Sidebar({ open, onClose }) {
  const { user, can, logout } = useAuth();
  const location = useLocation();
  const [modules, setModules] = useState([]);
  const [unreadByModule, setUnreadByModule] = useState({});
  const [aUneEquipe, setAUneEquipe] = useState(false);

  const currentModule = moduleFromPath(location.pathname);
  const currentSegment = location.pathname.split('/')[3] || '';
  // Un seul module déplié à la fois (accordéon) : celui de la page courante,
  // ou celui que l'utilisateur vient d'ouvrir.
  const [expanded, setExpanded] = useState(currentModule);
  useEffect(() => {
    if (currentModule) setExpanded(currentModule);
  }, [currentModule]);

  useEffect(() => {
    get('/modules').then((rows) => setModules(rows.filter((m) => m.is_navigable !== false))).catch(() => setModules([]));
  }, []);

  // « Mon équipe » n'apparaît que pour un responsable ayant des collaborateurs.
  const isSelfService = ['formateur', 'employe'].includes(user?.role);
  useEffect(() => {
    if (isSelfService || !can('rh', 'read')) return;
    get('/rh/employes/mon-equipe').then((rows) => setAUneEquipe(rows.length > 0)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSelfService]);

  useEffect(() => {
    const loadUnread = () => {
      get('/notifications').then((rows) => {
        const counts = {};
        for (const n of rows) {
          if (!n.lu) counts[n.module_code] = (counts[n.module_code] || 0) + 1;
        }
        setUnreadByModule(counts);
      }).catch(() => {});
    };
    loadUnread();
    // Rafraîchi au même rythme que la cloche de notifications n'étant pas
    // partagée entre les deux composants : un polling léger suffit ici,
    // le SSE temps réel reste la cloche elle-même.
    const interval = setInterval(loadUnread, 60000);
    return () => clearInterval(interval);
  }, []);

  const navCtx = { user, can, aUneEquipe };

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex h-screen w-64 shrink-0 transform flex-col bg-hq-blue text-white transition-transform duration-200 ease-in-out lg:static lg:translate-x-0 ${
        open ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      <div className="flex items-center gap-2 px-5 py-5">
        <img src="/logo.jpg" alt="Headquarters" className="h-9 w-9 rounded-lg object-cover" />
        <div className="flex-1">
          <p className="text-sm font-semibold leading-tight">Headquarters</p>
          <p className="text-xs text-slate-300">Application de gestion</p>
        </div>
        <button onClick={onClose} className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden">
          <X size={20} />
        </button>
      </div>

      <GlobalSearch />
      <NotificationBell />

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
        <NavLink to="/" end className={topLinkClass}>
          <LayoutDashboard size={18} /> Tableau de bord
        </NavLink>

        <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Modules
        </p>
        {modules.map((m) => {
          const Icon = moduleIcon(m.icon);
          const unread = unreadByModule[m.code] || 0;
          const items = moduleNavItems(m.code, navCtx);
          const isCurrent = currentModule === m.code;
          const isOpen = expanded === m.code && items.length > 0;

          const badge = unread > 0 && (
            <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-[1rem] place-items-center rounded-full bg-hq-orange px-1 text-[10px] font-semibold text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          );
          const iconTile = (
            <span className="relative grid h-6 w-6 shrink-0 place-items-center rounded" style={{ backgroundColor: m.color }}>
              <Icon size={14} className="text-white" />
              {badge}
            </span>
          );

          // Module sans sous-navigation : simple lien, comme avant.
          if (items.length === 0) {
            return (
              <NavLink key={m.code} to={`/modules/${m.code}`} className={topLinkClass}>
                {iconTile}
                <span className="leading-snug">{m.name}</span>
              </NavLink>
            );
          }

          return (
            <div key={m.code}>
              <button
                type="button"
                onClick={() => setExpanded(isOpen ? null : m.code)}
                aria-expanded={isOpen}
                className={`flex w-full items-center gap-3 rounded-lg border-l-2 px-3 py-2 text-left text-sm transition-colors ${
                  isCurrent
                    ? 'border-hq-orange bg-white/15 text-white'
                    : 'border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {iconTile}
                <span className="flex-1 leading-snug">{m.name}</span>
                <ChevronRight
                  size={15}
                  className={`shrink-0 text-slate-400 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`}
                />
              </button>
              {isOpen && <SubNav code={m.code} items={items} segment={isCurrent ? currentSegment : null} />}
            </div>
          );
        })}

        {user?.role === 'admin' && (
          <>
            <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Administration
            </p>
            <NavLink to="/admin/utilisateurs" className={topLinkClass}>
              <UserCog size={18} /> Utilisateurs
            </NavLink>
            <NavLink to="/admin/roles" className={topLinkClass}>
              <ShieldCheck size={18} /> Rôles & droits
            </NavLink>
            <NavLink to="/admin/parametres" className={topLinkClass}>
              <Building2 size={18} /> Paramètres entreprise
            </NavLink>
          </>
        )}
      </nav>

      <div className="border-t border-white/10 px-3 py-3">
        <div className="mb-2 px-2">
          <p className="truncate text-sm font-medium">{user?.full_name}</p>
          <p className="text-xs capitalize text-slate-400">{user?.role}</p>
        </div>
        <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/10 hover:text-white">
          <LogOut size={18} /> Se déconnecter
        </button>
      </div>
    </aside>
  );
}
