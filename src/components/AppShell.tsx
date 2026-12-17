import { NavLink, Outlet } from 'react-router-dom';
import { Icon, Logo, type IconName } from './Icons';

const NAV: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/', label: 'Inicio', icon: 'home', end: true },
  { to: '/guiones', label: 'Mis guiones', icon: 'doc' },
  { to: '/teleprompter', label: 'Teleprompter', icon: 'scroll' },
  { to: '/estudio', label: 'Estudio', icon: 'video' },
  { to: '/grabaciones', label: 'Grabaciones', icon: 'film' },
  { to: '/configuracion', label: 'Configuración', icon: 'settings' },
];

export function AppShell() {
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          <span>HECOtelempromter</span>
        </div>
        <nav className="nav" aria-label="Navegación principal">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="nav-link">
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      <main className="content">
        <Outlet />
      </main>

      <nav className="tabbar" aria-label="Navegación principal móvil">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className="tab-link">
            <Icon name={item.icon} size={22} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
