import type { Product } from '@bora/types';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../shared/api/client';
import { SiteChrome } from '../../shared/components/SiteChrome';
import { CatalogPage, ProductDetailPage } from './pages';

vi.mock('../../shared/api/client', () => ({
  api: { listCategories: vi.fn(), listProducts: vi.fn(), getProduct: vi.fn(), createSupportTicket: vi.fn() },
}));

vi.mock('../../app/providers/SessionProvider', () => ({
  useSession: () => ({ isFavorite: () => false }),
}));

vi.mock('../../app/providers/ToastProvider', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock('../../app/providers/I18nProvider', () => ({
  useI18n: () => ({ language: 'tr' }),
}));

const products = Array.from({ length: 23 }, (_, index): Product => {
  const number = index + 1;
  return {
    id: `product-${number}`,
    name: `Ürün ${number}`,
    slug: `urun-${number}`,
    brand: 'DJI',
    categoryId: 'drone',
    category: { id: 'drone', name: 'Drone', slug: 'drone', description: '' },
    shortDescription: '',
    description: '',
    price: 1000,
    effectivePrice: 1000,
    discountPercent: 0,
    stock: 1,
    sku: `SKU-${number}`,
    isPublished: true,
    isPurchasable: true,
    isBestseller: false,
    images: [],
    specs: [],
  };
});

it('accepts a guest quote request from a product page and shows the tracking link', async () => {
  vi.mocked(api.getProduct).mockResolvedValueOnce({
    ...products[0], isPurchasable: false, price: null, effectivePrice: null,
    packageOptions: [{ id: 'legacy', name: 'Eski Paket', price: 2000 }],
  });
  vi.mocked(api.createSupportTicket).mockResolvedValueOnce({
    id: 'ticket-1', ticketNumber: 'DSK-TEST1', trackingToken: 'test-token', trackingUrl: '/destek-takip/test-token',
    name: 'Test Müşteri', email: 'customer@example.com', orderNumber: null, subject: 'Teklif talebi', category: 'teklif',
    message: '', status: 'open', adminReply: null, repliedAt: null, createdAt: '', updatedAt: '',
  });

  render(
    <MemoryRouter initialEntries={['/urun/urun-1#teklif']}>
      <Routes><Route element={<ProductDetailPage />} path="/urun/:slug" /></Routes>
    </MemoryRouter>,
  );

  const form = await screen.findByRole('form', { name: 'Teklif talebi' });
  expect(screen.getByText('Teklif Üzerine')).toBeInTheDocument();
  expect(screen.queryByText('Eski Paket')).not.toBeInTheDocument();
  fireEvent.change(within(form).getByLabelText('Ad soyad'), { target: { value: 'Test Müşteri' } });
  fireEvent.change(within(form).getByLabelText('E-posta'), { target: { value: 'customer@example.com' } });
  fireEvent.change(within(form).getByLabelText('Adet'), { target: { value: '12' } });
  fireEvent.submit(form);

  expect(await screen.findByRole('link', { name: 'Talebimi Takip Et' })).toHaveAttribute('href', '/destek-takip/test-token');
  expect(api.createSupportTicket).toHaveBeenCalledWith({
    category: 'teklif', productId: 'product-1', name: 'Test Müşteri', email: 'customer@example.com', quantity: 12, message: '',
  }, undefined);
});

function CatalogLocation() {
  const { pathname, search } = useLocation();
  return <output aria-label="Catalog location">{pathname}{search}</output>;
}

function CatalogBackButton() {
  const navigate = useNavigate();
  return <button onClick={() => void navigate(-1)} type="button">Geri</button>;
}

function catalogRequest(index = -1) {
  return new URLSearchParams(vi.mocked(api.listProducts).mock.calls.at(index)?.[0]);
}

describe('CatalogPage pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listCategories).mockResolvedValue([]);
    vi.mocked(api.listProducts).mockImplementation(async (params) => {
      const query = new URLSearchParams(params);
      const page = Number(query.get('page'));
      const limit = Number(query.get('limit'));
      const offset = (page - 1) * limit;
      return {
        items: products.slice(offset, offset + limit),
        total: products.length,
        page,
        limit,
        availableFilters: { brands: [], series: [], features: [], priceRange: { min: 1000, max: 1000 }, sorts: [] },
      };
    });
  });

  it('appends each batch of products without navigating or replacing existing cards', async () => {
    render(
      <MemoryRouter initialEntries={['/katalog?sort=price-asc']}>
        <CatalogPage />
        <CatalogLocation />
      </MemoryRouter>,
    );

    await screen.findByText('1 - 10 / 23 ürün gösteriliyor');
    const firstProduct = screen.getByRole('heading', { name: 'Ürün 1' });
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(Object.fromEntries(catalogRequest())).toEqual({ page: '1', limit: '10', sort: 'price-asc' });

    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla ürün göster' }));

    await screen.findByText('1 - 20 / 23 ürün gösteriliyor');
    expect(screen.getAllByRole('article')).toHaveLength(20);
    expect(screen.getAllByRole('article')[10]).toHaveTextContent('Ürün 11');
    expect(screen.getByRole('heading', { name: 'Ürün 1' })).toBe(firstProduct);
    expect(Object.fromEntries(catalogRequest())).toEqual({ page: '2', limit: '10', sort: 'price-asc' });

    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla ürün göster' }));

    await screen.findByText('1 - 23 / 23 ürün gösteriliyor');
    expect(screen.getByLabelText('Catalog location')).toHaveTextContent(/^\/katalog\?sort=price-asc$/);
    expect(screen.getByRole('heading', { name: 'Ürün 1' })).toBe(firstProduct);
    expect(screen.getAllByRole('article')).toHaveLength(23);
    expect(screen.queryByRole('button', { name: 'Daha fazla ürün göster' })).not.toBeInTheDocument();
    expect(Object.fromEntries(catalogRequest())).toEqual({ page: '3', limit: '10', sort: 'price-asc' });

    fireEvent.change(screen.getByDisplayValue('Fiyat Artan'), { target: { value: 'price-desc' } });

    await screen.findByText('1 - 10 / 23 ürün gösteriliyor');
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(Object.fromEntries(catalogRequest())).toEqual({ page: '1', limit: '10', sort: 'price-desc' });
  });

  it('keeps the current products on error and retries the same page', async () => {
    render(
      <MemoryRouter>
        <CatalogPage />
      </MemoryRouter>,
    );

    await screen.findByText('1 - 10 / 23 ürün gösteriliyor');
    vi.mocked(api.listProducts).mockRejectedValueOnce(new Error('request failed'));
    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla ürün göster' }));

    await screen.findByRole('alert');
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(Object.fromEntries(catalogRequest())).toEqual({ page: '2', limit: '10', sort: 'newest' });

    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla ürün göster' }));

    await screen.findByText('1 - 20 / 23 ürün gösteriliyor');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(Object.fromEntries(catalogRequest())).toEqual({ page: '2', limit: '10', sort: 'newest' });
  });

  it('returns to the last available page from an old page link', async () => {
    render(
      <MemoryRouter initialEntries={['/katalog?page=8&saleMode=purchasable']}>
        <CatalogPage />
      </MemoryRouter>,
    );

    await screen.findByText('21 - 23 / 23 ürün gösteriliyor');
    expect(Object.fromEntries(catalogRequest(0))).toEqual({ page: '8', limit: '10', saleMode: 'purchasable', sort: 'newest' });
    expect(Object.fromEntries(catalogRequest(1))).toEqual({ page: '3', limit: '10', saleMode: 'purchasable', sort: 'newest' });
  });

  it('starts a global product search from the header and keeps the query when loading more', async () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route element={<SiteChrome />}>
            <Route element={<h1>Ana sayfa</h1>} index />
            <Route element={<CatalogPage />} path="katalog" />
          </Route>
        </Routes>
        <CatalogLocation />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Katalogda ara' }));
    const form = screen.getByRole('search', { name: 'Mağaza araması' });
    const input = within(form).getByRole('searchbox');
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: '  DJI  Mini4  ' } });
    fireEvent.submit(form);

    await screen.findByText('“DJI Mini4” için 23 ürün bulundu.');
    expect(screen.queryByRole('search', { name: 'Mağaza araması' })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('DJI Mini4');
    expect(screen.getByLabelText('Catalog location')).toHaveTextContent(/^\/katalog\?search=DJI\+Mini4$/);
    expect(Object.fromEntries(catalogRequest())).toEqual({ search: 'DJI Mini4', sort: 'relevance', page: '1', limit: '10' });

    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla ürün göster' }));

    await screen.findByText('1 - 20 / 23 ürün gösteriliyor');
    expect(Object.fromEntries(catalogRequest())).toEqual({ search: 'DJI Mini4', sort: 'relevance', page: '2', limit: '10' });
  });

  it('replaces the search term from the catalog and starts again at the first page', async () => {
    render(
      <MemoryRouter initialEntries={['/katalog?search=Mavic&page=2&saleMode=purchasable']}>
        <CatalogPage />
      </MemoryRouter>,
    );

    await screen.findByText('11 - 20 / 23 ürün gösteriliyor');
    vi.mocked(api.listProducts).mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      limit: 10,
      availableFilters: { brands: [], series: [], features: [], priceRange: { min: 0, max: 0 }, sorts: [] },
    });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Osmo' } });
    fireEvent.submit(screen.getByRole('search', { name: 'Katalog araması' }));

    await screen.findByText('Ürün bulunamadı');
    expect(screen.getByText('“Osmo” için 0 ürün bulundu.')).toBeInTheDocument();
    expect(Object.fromEntries(catalogRequest())).toEqual({ search: 'Osmo', saleMode: 'purchasable', sort: 'relevance', page: '1', limit: '10' });
  });

  it('renders brand checkboxes and preserves selections through filters, loading more and browser history', async () => {
    const cameras = products.map((product, index) => ({ ...product, brand: index < 12 ? 'Sony' : 'Canon' }));
    vi.mocked(api.listProducts).mockImplementation(async (params) => {
      const query = new URLSearchParams(params);
      const page = Number(query.get('page'));
      const limit = Number(query.get('limit'));
      const brands = query.getAll('brand');
      const visible = cameras.filter((product) => !brands.length || brands.includes(product.brand.toLowerCase()));
      return {
        items: visible.slice((page - 1) * limit, page * limit), total: visible.length, page, limit,
        availableFilters: {
          brands: [{ label: 'Canon', value: 'canon', count: 11 }, { label: 'Sony', value: 'sony', count: 12 }],
          series: [], features: [], priceRange: { min: 1000, max: 1000 }, sorts: [],
        },
      };
    });

    render(
      <MemoryRouter initialEntries={['/kategori/aynasiz?search=Full+Frame&minPrice=900&brand=SONY&page=2']}>
        <Routes><Route element={<CatalogPage />} path="/kategori/:slug" /></Routes>
        <CatalogBackButton />
      </MemoryRouter>,
    );

    await screen.findByText('11 - 12 / 12 ürün gösteriliyor');
    const filtersToggle = screen.getByRole('button', { name: 'Filtreler' });
    fireEvent.click(filtersToggle);
    const brands = within(screen.getByRole('group', { name: 'MARKALAR' }));
    const sony = brands.getByRole('checkbox', { name: 'Sony (12)' });
    const canon = brands.getByRole('checkbox', { name: 'Canon (11)' });
    expect(filtersToggle).toHaveAttribute('aria-expanded', 'true');
    expect(sony).toBeChecked();
    expect(canon).not.toBeChecked();

    fireEvent.click(canon);

    await screen.findByText('1 - 10 / 23 ürün gösteriliyor');
    expect(sony).toBeChecked();
    expect(canon).toBeChecked();
    expect(catalogRequest().getAll('brand')).toEqual(['sony', 'canon']);
    expect(catalogRequest().get('section')).toBe('aynasiz');
    expect(catalogRequest().get('search')).toBe('Full Frame');
    expect(catalogRequest().get('minPrice')).toBe('900');
    expect(catalogRequest().get('page')).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla ürün göster' }));

    await screen.findByText('1 - 20 / 23 ürün gösteriliyor');
    expect(catalogRequest().getAll('brand')).toEqual(['sony', 'canon']);
    expect(catalogRequest().get('page')).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: 'Geri' }));

    await screen.findByText('11 - 12 / 12 ürün gösteriliyor');
    expect(sony).toBeChecked();
    expect(canon).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'FİLTRELERİ TEMİZLE' }));

    await screen.findByText('1 - 10 / 23 ürün gösteriliyor');
    expect(sony).not.toBeChecked();
    expect(catalogRequest().has('brand')).toBe(false);
    expect(catalogRequest().get('search')).toBe('Full Frame');
  });
});
