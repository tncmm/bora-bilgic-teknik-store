import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { SiteChrome } from './SiteChrome';

vi.mock('../../app/providers/SessionProvider', () => ({
  useSession: () => ({ cartCount: 0, isAuthenticated: false }),
}));

vi.mock('../api/client', () => ({
  api: {
    listCategories: vi.fn().mockResolvedValue([
      { id: 'mirrorless', name: 'Aynasız Fotoğraf Makineleri', slug: 'aynasiz-fotograf-makineleri' },
    ]),
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('switches to the menu when category links no longer fit and restores the inline navigation when they fit again', async () => {
  let navWidth = 800;
  let availableWidth = 1000;
  let resize = () => {};
  vi.stubGlobal('innerWidth', 1505);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('dji-nav--inline')) return new DOMRect(0, 0, navWidth);
    const compact = this.closest('.dji-header')?.classList.contains('dji-header--compact');
    if (this.classList.contains('dji-nav__viewport')) return new DOMRect(0, 0, availableWidth - (compact ? 42 : 0));
    if (this.classList.contains('dji-header__toggle')) return new DOMRect(0, 0, compact ? 42 : 0);
    return new DOMRect();
  });

  render(<MemoryRouter><SiteChrome /></MemoryRouter>);
  const category = await screen.findByRole('link', { name: 'Aynasız Fotoğraf Makineleri' });
  expect(category).toHaveAttribute('href', '/kategori/aynasiz-fotograf-makineleri');

  navWidth = 1100;
  act(() => resize());
  expect(screen.queryByRole('navigation', { name: 'Ana menü' })).not.toBeInTheDocument();

  const menu = screen.getByRole('button', { name: 'Menü' });
  fireEvent.click(menu);
  const drawer = screen.getByRole('navigation', { name: 'Ana menü' });
  expect(within(drawer).getByRole('link', { name: 'Aynasız Fotoğraf Makineleri' })).toBeInTheDocument();
  expect(menu).toHaveAttribute('aria-expanded', 'true');

  fireEvent.keyDown(drawer, { key: 'Escape' });
  expect(menu).toHaveFocus();
  expect(menu).toHaveAttribute('aria-expanded', 'false');

  availableWidth = 1100;
  act(() => resize());
  expect(screen.getByRole('navigation', { name: 'Ana menü' })).toHaveClass('dji-nav--inline');
});
