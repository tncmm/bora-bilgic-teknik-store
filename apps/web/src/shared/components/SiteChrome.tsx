import { NavLink, Outlet, useNavigate, useSearchParams } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';

import type { Category } from '@bora/types';

import { useSession } from '../../app/providers/SessionProvider';
import { api } from '../api/client';
import { storefrontSections } from '../lib/storefront';
import { ProductSearchForm } from './ProductSearchForm';

export function SiteChrome() {
  const { cartCount, isAuthenticated } = useSession();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const searchToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void api.listCategories().then(setCategories).catch(() => undefined);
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

  return (
    <div className="dji-site-shell">
      <header className="dji-header">
        <div className="ui-shell dji-header__inner">
          <NavLink className="dji-wordmark" onClick={closePanels} to="/">
            <img src="/logo.png" alt="Bora Bilgiç" className="dji-logo" />
          </NavLink>

          <nav className={`dji-nav ${menuOpen ? 'is-open' : ''}`}>
            <NavLink end onClick={closePanels} to="/">
              ANASAYFA
            </NavLink>
            {(categories.length > 0
              ? categories.map((category) => ({ slug: category.slug, label: category.name, path: `/kategori/${category.slug}` }))
              : storefrontSections
            ).map((section) => (
              <NavLink key={section.slug} onClick={closePanels} to={section.path}>
                {section.label.toUpperCase()}
              </NavLink>
            ))}
            <NavLink onClick={closePanels} to="/destek">DESTEK</NavLink>
            <NavLink onClick={closePanels} to="/iletisim">İLETİŞİM</NavLink>
          </nav>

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
              aria-label="Menü"
              className="dji-header__toggle"
              onClick={() => {
                setSearchOpen(false);
                setMenuOpen((value) => !value);
              }}
              type="button"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
          </div>
        </div>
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
