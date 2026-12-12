import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';

import { useSession } from '../../app/providers/SessionProvider';
import { api } from '../api/client';
import { AdminIcon, type AdminIconName } from './AdminIcon';

export interface AdminOutletContext {
  setMaintenanceOn: (enabled: boolean) => void;
}

interface NavigationItem {
  to: string;
  label: string;
  icon: AdminIconName;
}

const navigation: { label: string; items: NavigationItem[] }[] = [
  {
    label: 'Mağaza yönetimi',
    items: [
      { to: '/admin', label: 'Genel bakış', icon: 'overview' },
      { to: '/admin/siparisler', label: 'Siparişler', icon: 'orders' },
      { to: '/admin/destek', label: 'Destek talepleri', icon: 'support' },
    ],
  },
  {
    label: 'Katalog',
    items: [
      { to: '/admin/urunler', label: 'Ürünler', icon: 'products' },
      { to: '/admin/kategoriler', label: 'Kategoriler', icon: 'categories' },
      { to: '/admin/markalar', label: 'Markalar', icon: 'brands' },
    ],
  },
  {
    label: 'İçerik ve ayarlar',
    items: [
      { to: '/admin/kampanyalar', label: 'Kampanyalar', icon: 'campaigns' },
      { to: '/admin/hero-gorselleri', label: 'Ana görseller', icon: 'image' },
      { to: '/admin/kullanicilar', label: 'Kullanıcılar', icon: 'users' },
      { to: '/admin/iletisim', label: 'Site ayarları', icon: 'settings' },
    ],
  },
];

function AdminNavigation({ close }: { close?: () => void }) {
  return (
    <>
      <div className="admin-sidebar__heading">
        <Link className="admin-brand" onClick={close} to="/admin">
          <img src="/favicon.svg" alt="" width="38" height="38" />
          <span><strong>Bora Bilgiç Teknik</strong><small>Yönetim paneli</small></span>
        </Link>
        {close ? (
          <button aria-label="Menüyü kapat" className="admin-icon-button" onClick={close} type="button">
            <AdminIcon name="close" />
          </button>
        ) : null}
      </div>
      <nav aria-label="Yönetim paneli" className="admin-sidebar__nav">
        {navigation.map((group) => (
          <div className="admin-nav-group" key={group.label}>
            <p>{group.label}</p>
            {group.items.map((item) => (
              <NavLink end={item.to === '/admin'} key={item.to} onClick={close} to={item.to}>
                <AdminIcon name={item.icon} />
                {item.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </>
  );
}

export function AdminChrome() {
  const { user } = useSession();
  const { pathname } = useLocation();
  const [maintenanceOn, setMaintenanceOn] = useState(false);
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const section = navigation.find((group) => group.items.some((item) =>
    pathname === item.to || (item.to !== '/admin' && pathname.startsWith(`${item.to}/`)),
  ));
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Yönetici';
  const initials = `${user?.firstName?.charAt(0) ?? ''}${user?.lastName?.charAt(0) ?? ''}`.toLocaleUpperCase('tr') || 'Y';

  useEffect(() => {
    let active = true;
    mobileMenu.current?.close();
    api.getSiteStatus()
      .then((status) => { if (active) setMaintenanceOn(status.maintenanceMode); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [pathname]);

  useEffect(() => {
    const wide = window.matchMedia('(min-width: 901px)');
    const closeOnDesktop = () => { if (wide.matches) mobileMenu.current?.close(); };
    wide.addEventListener('change', closeOnDesktop);
    return () => wide.removeEventListener('change', closeOnDesktop);
  }, []);

  const profile = (
    <div className="admin-sidebar__profile">
      <span aria-hidden="true" className="admin-avatar">{initials}</span>
      <div><strong>{name}</strong><small>Yönetici hesabı</small></div>
    </div>
  );

  return (
    <div className="admin-layout">
      <a className="admin-skip-link" href="#admin-content">İçeriğe geç</a>
      <aside className="admin-sidebar admin-sidebar--desktop">
        <AdminNavigation />
        {profile}
      </aside>

      <dialog aria-label="Yönetim menüsü" className="admin-sidebar admin-sidebar--drawer" id="admin-mobile-menu" ref={mobileMenu}>
        <AdminNavigation close={() => mobileMenu.current?.close()} />
        {profile}
      </dialog>

      <div className="admin-workspace">
        <header className="admin-topbar">
          <div className="admin-topbar__context">
            <button
              aria-controls="admin-mobile-menu"
              aria-haspopup="dialog"
              aria-label="Yönetim menüsünü aç"
              className="admin-icon-button admin-menu-toggle"
              onClick={() => mobileMenu.current?.showModal()}
              type="button"
            >
              <AdminIcon name="menu" />
            </button>
            <Link className="admin-topbar__home" to="/admin">Yönetim paneli</Link>
            {section && pathname !== '/admin' ? (
              <span className="admin-topbar__section"><AdminIcon name="chevron" />{section.label}</span>
            ) : null}
          </div>
          <Link className="ui-button ui-button--secondary admin-store-link" to="/">
            <AdminIcon name="external" />
            <span>Mağazayı gör</span>
          </Link>
        </header>
        <main className="admin-content" id="admin-content" tabIndex={-1}>
          {maintenanceOn ? (
            <Link className="admin-maintenance" to="/admin/iletisim">
              <AdminIcon name="alert" /> Bakım modu etkin <AdminIcon name="arrow" />
            </Link>
          ) : null}
          <Suspense fallback={<p className="admin-loading" role="status">Sayfa yükleniyor…</p>}>
            <Outlet context={{ setMaintenanceOn }} />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
