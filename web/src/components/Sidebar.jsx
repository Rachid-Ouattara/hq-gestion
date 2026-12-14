import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Building2, ChevronRight, LayoutDashboard, LogOut, PanelLeftClose, PanelLeftOpen, ShieldCheck, UserCog, X,
} from 'lucide-react';
import { get } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { moduleIcon } from '../lib/moduleIcons.js';
import { moduleItemPath, moduleNavItems, moduleVisible } from '../lib/moduleNav.js';
import NotificationBell from './NotificationBell.jsx';
import GlobalSearch from './GlobalSearch.jsx';

const COLLAPSED_KEY = 'hq.sidebar.reduit';

// Préférence de l'utilisateur (navigateur) : menu réduit en colonne d'icônes.
// Le stockage peut être indisponible (navigation privée) : on retombe alors
// sur le menu complet.
function readCollapsed() {
  try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
}
function writeCollapsed(value) {
  try { localStorage.setItem(COLLAPSED_KEY, value ? '1' : '0'); } catch { /* ignoré */ }
}

/** Vrai sur grand écran (≥ lg) : la colonne réduite n'existe que là ; sur
 * mobile le menu reste un tiroir complet. */
function useIsDesktop() {
  const query = '(min-width: 1024px)';
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = (e) => setMatches(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return matches;
}

const rowClass = (active, rail) =>
  `flex items-center gap-3 rounded-lg border-l-2 py-2 text-sm transition-colors ${
    rail ? 'justify-center px-0' : 'px-3'
  } ${
    active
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

/** Première page d'un module (son Aperçu en général) : cible du clic sur son nom. */
function firstPath(code, items) {
  const first = items[0]?.children ? items[0].children[0] : items[0];
  return first ? moduleItemPath(code, first) : `/modules/${code}`;
}

export default function Sidebar({ open, onClose }) {
  const { user, can, logout } = useAuth();
  const location = useLocation();
  const isDesktop = useIsDesktop();
  const [modules, setModules] = useState([]);
  const [unreadByModule, setUnreadByModule] = useState({});
  const [aUneEquipe, setAUneEquipe] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const rail = collapsed && isDesktop;

  // Page d'un module masqué pour ce rôle (ex. fiche d'un courrier ouverte
  // depuis « Mes courriers ») : on reste repéré dans son espace RH.
  const moduleDeLaPage = moduleFromPath(location.pathname);
  const currentModule = moduleDeLaPage && !moduleVisible(moduleDeLaPage, user) ? 'rh' : moduleDeLaPage;
  const currentSegment = location.pathname.split('/')[3] || '';

  // Plusieurs modules peuvent être dépliés ; celui de la page courante l'est
  // toujours à l'arrivée sur une de ses pages.
  const [expanded, setExpanded] = useState(() => new Set(currentModule ? [currentModule] : []));
  useEffect(() => {
    if (currentModule) setExpanded((s) => (s.has(currentModule) ? s : new Set(s).add(currentModule)));
  }, [currentModule]);
  const toggle = (code) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(code)) next.delete(code); else next.add(code);
      return next;
    });

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      writeCollapsed(!c);
      return !c;
    });
  };

  useEffect(() => {
    get('/modules').then((rows) => setModules(rows.filter((m) => m.is_navigable !== false && moduleVisible(m.code, user)))).catch(() => setModules([]));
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
  const topLinkClass = ({ isActive }) => rowClass(isActive, rail);
  const caption = (text) =>
    rail ? (
      <div className="mx-3 my-3 border-t border-white/10" />
    ) : (
      <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">{text}</p>
    );

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex h-screen shrink-0 transform flex-col bg-hq-blue text-white transition-[transform,width] duration-200 ease-in-out lg:static lg:translate-x-0 ${
        rail ? 'w-16' : 'w-64'
      } ${open ? 'translate-x-0' : '-translate-x-full'}`}
    >
      <div className={`flex items-center gap-2 py-5 ${rail ? 'flex-col px-2' : 'px-5'}`}>
        <img src="/logo.jpg" alt="Headquarters" className="h-9 w-9 rounded-lg object-cover" />
        {!rail && (
          <div className="flex-1">
            <p className="text-sm font-semibold leading-tight">Headquarters</p>
            <p className="text-xs text-slate-300">Application de gestion</p>
          </div>
        )}
        <button
          onClick={toggleCollapsed}
          title={rail ? 'Déployer le menu' : 'Réduire le menu'}
          aria-label={rail ? 'Déployer le menu' : 'Réduire le menu'}
          className="hidden rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:block"
        >
          {rail ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
        <button onClick={onClose} className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden">
          <X size={20} />
        </button>
      </div>

      <GlobalSearch compact={rail} />
      <NotificationBell compact={rail} />

      <nav className={`flex-1 space-y-1 overflow-y-auto py-2 ${rail ? 'px-2' : 'px-3'}`}>
        <NavLink to="/" end className={topLinkClass} title={rail ? 'Tableau de bord' : undefined}>
          <LayoutDashboard size={18} /> {!rail && 'Tableau de bord'}
        </NavLink>

        {caption('Modules')}
        {modules.map((m) => {
          const Icon = moduleIcon(m.icon);
          const unread = unreadByModule[m.code] || 0;
          const items = moduleNavItems(m.code, navCtx);
          const isCurrent = currentModule === m.code;
          const isOpen = !rail && expanded.has(m.code) && items.length > 0;

          const iconTile = (
            <span className="relative grid h-6 w-6 shrink-0 place-items-center rounded" style={{ backgroundColor: m.color }}>
              <Icon size={14} className="text-white" />
              {unread > 0 && (
                <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-[1rem] place-items-center rounded-full bg-hq-orange px-1 text-[10px] font-semibold text-white">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </span>
          );

          // Colonne réduite, ou module sans sous-navigation : un seul lien
          // vers la première page du module.
          if (rail || items.length === 0) {
            return (
              <NavLink
                key={m.code}
                to={firstPath(m.code, items)}
                title={rail ? m.name : undefined}
                aria-label={rail ? (unread > 0 ? `${m.name} (${unread} notification${unread > 1 ? 's' : ''})` : m.name) : undefined}
                className={() => rowClass(isCurrent, rail)}
              >
                {iconTile}
                {!rail && <span className="leading-snug">{m.name}</span>}
              </NavLink>
            );
          }

          // Le nom mène à l'Aperçu (et déplie) ; la flèche déplie/replie seule.
          return (
            <div key={m.code}>
              <div className={`${rowClass(isCurrent, false)} !py-0 !pr-1`}>
                <NavLink
                  to={firstPath(m.code, items)}
                  onClick={() => setExpanded((s) => new Set(s).add(m.code))}
                  className="flex flex-1 items-center gap-3 py-2"
                >
                  {iconTile}
                  <span className="leading-snug">{m.name}</span>
                </NavLink>
                <button
                  type="button"
                  onClick={() => toggle(m.code)}
                  aria-expanded={isOpen}
                  aria-label={isOpen ? `Replier ${m.name}` : `Déplier ${m.name}`}
                  title={isOpen ? 'Replier' : 'Déplier'}
                  className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <ChevronRight size={15} className={`transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
                </button>
              </div>
              {isOpen && <SubNav code={m.code} items={items} segment={isCurrent ? currentSegment : null} />}
            </div>
          );
        })}

        {user?.role === 'admin' && (
          <>
            {caption('Administration')}
            <NavLink to="/admin/utilisateurs" className={topLinkClass} title={rail ? 'Utilisateurs' : undefined}>
              <UserCog size={18} /> {!rail && 'Utilisateurs'}
            </NavLink>
            <NavLink to="/admin/roles" className={topLinkClass} title={rail ? 'Rôles & droits' : undefined}>
              <ShieldCheck size={18} /> {!rail && 'Rôles & droits'}
            </NavLink>
            <NavLink to="/admin/parametres" className={topLinkClass} title={rail ? 'Paramètres entreprise' : undefined}>
              <Building2 size={18} /> {!rail && 'Paramètres entreprise'}
            </NavLink>
          </>
        )}
      </nav>

      <div className={`border-t border-white/10 py-3 ${rail ? 'px-2' : 'px-3'}`}>
        {rail ? (
          <div
            title={`${user?.full_name || ''} (${user?.role || ''})`}
            className="mx-auto mb-2 grid h-8 w-8 place-items-center rounded-full bg-white/15 text-xs font-semibold"
          >
            {(user?.full_name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
          </div>
        ) : (
          <div className="mb-2 px-2">
            <p className="truncate text-sm font-medium">{user?.full_name}</p>
            <p className="text-xs capitalize text-slate-400">{user?.role}</p>
          </div>
        )}
        <button
          onClick={logout}
          title={rail ? 'Se déconnecter' : undefined}
          className={`flex w-full items-center gap-2 rounded-lg py-2 text-sm text-slate-300 hover:bg-white/10 hover:text-white ${
            rail ? 'justify-center px-0' : 'px-3'
          }`}
        >
          <LogOut size={18} /> {!rail && 'Se déconnecter'}
        </button>
      </div>
    </aside>
  );
}
