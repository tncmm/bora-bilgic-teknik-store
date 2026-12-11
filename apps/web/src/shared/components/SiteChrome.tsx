import { NavLink, Outlet, useNavigate, useSearchParams } from 'react-router-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Category } from '@bora/types';

import { useSession } from '../../app/providers/SessionProvider';
import { api } from '../api/client';
import { storefrontSections } from '../lib/storefront';
import { ProductSearchForm } from './ProductSearchForm';

export function SiteChrome() {
  const { cartCount, isAuthenticated } = useSession();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [compactMenu, setCompactMenu] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const navViewportRef = useRef<HTMLDivElement>(null);
  const inlineNavRef = useRef<HTMLElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void api.listCategories().then(setCategories).catch(() => undefined);
  }, []);

  useLayoutEffect(() => {
    const viewport = navViewportRef.current;
    const nav = inlineNavRef.current;
    const toggle = menuToggleRef.current;
    const actions = toggle?.parentElement;
    if (!viewport || !nav || !toggle || !actions) return;

    const updateMenuLayout = () => {
      const toggleWidth = toggle.getBoundingClientRect().width;
      const toggleGap = toggleWidth ? Number.parseFloat(getComputedStyle(actions).columnGap) || 0 : 0;
      // Measure the space the links would have with the menu button hidden.
      const availableWidth = viewport.getBoundingClientRect().width + toggleWidth + toggleGap;
      const needsDrawer = window.innerWidth <= 960 || nav.getBoundingClientRect().width > availableWidth + 0.5;
      setCompactMenu(needsDrawer);
      if (!needsDrawer) setMenuOpen(false);
    };

    updateMenuLayout();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(updateMenuLayout);
    observer?.observe(viewport);
    observer?.observe(nav);
    window.addEventListener('resize', updateMenuLayout);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateMenuLayout);
    };
  }, []);

  function closePanels() {
    setMenuOpen(false);
    setSearchOpen(false);
  }

  function submitSearch(query: string) {
    if (!query) return;

    closePanels();
    navigate({ pathname: '/katalog', search: new URLSearchParams({ search: query }).toString() });
  }

  const navigationLinks = (
    <>
      <NavLink end onClick={closePanels} to="/">Anasayfa</NavLink>
      {(categories.length > 0
        ? categories.map((category) => ({ slug: category.slug, label: category.name, path: `/kategori/${category.slug}` }))
        : storefrontSections
      ).map((section) => (
        <NavLink key={section.slug} onClick={closePanels} to={section.path}>{section.label}</NavLink>
      ))}
    </>
  );

  return (
    <div className="dji-site-shell">
      <header className={`dji-header${compactMenu ? ' dji-header--compact' : ''}`}>
        <div className="ui-shell dji-header__inner">
          <NavLink className="dji-wordmark" onClick={closePanels} to="/">
            <img src="/logo.png" alt="Bora Bilgiç" className="dji-logo" width={2013} height={375} />
          </NavLink>

          <div className="dji-nav__viewport" ref={navViewportRef}>
            <nav aria-hidden={compactMenu || undefined} aria-label="Ana menü" className="dji-nav dji-nav--inline" inert={compactMenu} ref={inlineNavRef}>
              {navigationLinks}
            </nav>
          </div>

          <div className="dji-header__actions">
            <button
              aria-controls={searchOpen ? 'storefront-search' : undefined}
              aria-expanded={searchOpen}
              aria-label="Katalogda ara"
              className="dji-header__icon"
              onClick={() => {
                setMenuOpen(false);
                setSearchOpen((value) => !value);
              }}
              ref={searchToggleRef}
              type="button"
            >
              <span aria-hidden="true" className="material-symbols-outlined">search</span>
            </button>
            <NavLink aria-label="Hesap" className="dji-header__icon" onClick={closePanels} to={isAuthenticated ? '/profil' : '/giris'}>
              <span className="material-symbols-outlined">person</span>
            </NavLink>
            <NavLink aria-label="Sepet" className="dji-header__icon dji-cart-link" onClick={closePanels} to="/sepet">
              <span className="material-symbols-outlined">shopping_cart</span>
              {cartCount > 0 ? <span className="dji-cart-count">{cartCount}</span> : null}
            </NavLink>
            <button
              aria-controls={menuOpen ? 'storefront-menu' : undefined}
              aria-expanded={menuOpen}
              aria-label="Menü"
              className="dji-header__toggle"
              onClick={() => {
                setSearchOpen(false);
                setMenuOpen((value) => !value);
              }}
              ref={menuToggleRef}
              type="button"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
          </div>
        </div>
        {compactMenu && menuOpen ? (
          <nav
            aria-label="Ana menü"
            className="dji-nav dji-nav--drawer"
            id="storefront-menu"
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              setMenuOpen(false);
              menuToggleRef.current?.focus();
            }}
          >
            {navigationLinks}
          </nav>
        ) : null}
        {searchOpen ? (
          <div
            className="dji-header__search"
            id="storefront-search"
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              setSearchOpen(false);
              searchToggleRef.current?.focus();
            }}
          >
            <div className="ui-shell">
              <ProductSearchForm autoFocus initialQuery={searchParams.get('search') ?? ''} label="Mağaza araması" onSearch={submitSearch} />
            </div>
          </div>
        ) : null}
      </header>

      <main className="dji-main">
        <Outlet />
      </main>
    </div>
  );
}
