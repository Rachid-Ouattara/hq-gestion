import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Building2, LayoutDashboard, ShieldCheck, UserCog, LogOut, X } from 'lucide-react';
import { get } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { moduleIcon } from '../lib/moduleIcons.js';
import NotificationBell from './NotificationBell.jsx';
import GlobalSearch from './GlobalSearch.jsx';

export default function Sidebar({ open, onClose }) {
  const { user, logout } = useAuth();
  const [modules, setModules] = useState([]);
  const [unreadByModule, setUnreadByModule] = useState({});

  useEffect(() => {
    get('/modules').then((rows) => setModules(rows.filter((m) => m.is_navigable !== false))).catch(() => setModules([]));
  }, []);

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

  const linkClass = ({ isActive }) =>
    `flex items-center gap-3 rounded-lg border-l-2 px-3 py-2 text-sm transition-colors ${
      isActive
        ? 'border-hq-orange bg-white/15 text-white'
        : 'border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
    }`;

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
        <NavLink to="/" end className={linkClass}>
          <LayoutDashboard size={18} /> Tableau de bord
        </NavLink>

        <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Modules
        </p>
        {modules.map((m) => {
          const Icon = moduleIcon(m.icon);
          const unread = unreadByModule[m.code] || 0;
          return (
            <NavLink key={m.code} to={`/modules/${m.code}`} className={linkClass}>
              <span
                className="relative grid h-6 w-6 shrink-0 place-items-center rounded"
                style={{ backgroundColor: m.color }}
              >
                <Icon size={14} className="text-white" />
                {unread > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-[1rem] place-items-center rounded-full bg-hq-orange px-1 text-[10px] font-semibold text-white">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </span>
              <span className="truncate">{m.name}</span>
            </NavLink>
          );
        })}

        {user?.role === 'admin' && (
          <>
            <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Administration
            </p>
            <NavLink to="/admin/utilisateurs" className={linkClass}>
              <UserCog size={18} /> Utilisateurs
            </NavLink>
            <NavLink to="/admin/roles" className={linkClass}>
              <ShieldCheck size={18} /> Rôles & droits
            </NavLink>
            <NavLink to="/admin/parametres" className={linkClass}>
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
