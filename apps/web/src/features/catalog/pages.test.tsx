import type { Product } from '@bora/types';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../shared/api/client';
import { CatalogPage } from './pages';

vi.mock('../../shared/api/client', () => ({
  api: { listCategories: vi.fn(), listProducts: vi.fn() },
}));

vi.mock('../../app/providers/SessionProvider', () => ({
  useSession: () => ({ isFavorite: () => false }),
}));

vi.mock('../../app/providers/ToastProvider', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

const products = Array.from({ length: 13 }, (_, index): Product => {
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

describe('CatalogPage pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listCategories).mockResolvedValue([]);
    vi.mocked(api.listProducts).mockImplementation(async (params) => {
      const page = Number(params?.page);
      const limit = Number(params?.limit);
      const offset = (page - 1) * limit;
      return {
        items: products.slice(offset, offset + limit),
        total: products.length,
        page,
        limit,
        availableFilters: { series: [], features: [], priceRange: { min: 1000, max: 1000 }, sorts: [] },
      };
    });
  });

  it('loads 10 products at a time and preserves sorting when moving between pages', async () => {
    render(
      <MemoryRouter initialEntries={['/katalog?sort=price-asc']}>
        <CatalogPage />
      </MemoryRouter>,
    );

    await screen.findByText('1 - 10 / 13 ürün gösteriliyor');
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'Önceki sayfa' })).toBeDisabled();
    expect(api.listProducts).toHaveBeenLastCalledWith({ page: '1', limit: '10', sort: 'price-asc' });

    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));

    await screen.findByText('11 - 13 / 13 ürün gösteriliyor');
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.getByRole('heading', { name: 'Ürün 11' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sonraki sayfa' })).toBeDisabled();
    expect(api.listProducts).toHaveBeenLastCalledWith({ page: '2', limit: '10', sort: 'price-asc' });

    fireEvent.click(screen.getByRole('button', { name: 'Önceki sayfa' }));

    await screen.findByText('1 - 10 / 13 ürün gösteriliyor');
    expect(api.listProducts).toHaveBeenLastCalledWith({ page: '1', limit: '10', sort: 'price-asc' });
  });

  it('returns to the last available page from an old page link', async () => {
    render(
      <MemoryRouter initialEntries={['/katalog?page=8&saleMode=purchasable']}>
        <CatalogPage />
      </MemoryRouter>,
    );

    await screen.findByText('11 - 13 / 13 ürün gösteriliyor');
    expect(api.listProducts).toHaveBeenNthCalledWith(1, { page: '8', limit: '10', saleMode: 'purchasable', sort: 'newest' });
    expect(api.listProducts).toHaveBeenNthCalledWith(2, { page: '2', limit: '10', saleMode: 'purchasable', sort: 'newest' });
  });
});
