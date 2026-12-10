import { describe, expect, it, vi } from 'vitest';

import { CatalogRepository } from './catalog.repository.js';

const { findMany, count } = vi.hoisted(() => ({ findMany: vi.fn(), count: vi.fn() }));

vi.mock('../../db/prisma.js', () => ({ prisma: { product: { findMany, count } } }));

const baseProduct = {
  brand: 'DJI',
  series: 'Mavic Serisi',
  shortDescription: '',
  description: '',
  featureTags: ['4K'],
  price: 1_000,
  isPurchasable: true,
};

const drone = { ...baseProduct, id: 'drone', sku: 'SKU-1', name: 'DJI Mavic 3', slug: 'dji-mavic-3' };
const pack = { ...baseProduct, id: 'pack', sku: 'SKU-2', name: 'DJI Mavic 3 Combo', slug: 'mavic-3-combo' };
const bag = {
  ...baseProduct,
  id: 'bag',
  sku: 'SKU-3',
  name: 'Taşıma Çantası',
  slug: 'canta',
  series: 'Aksesuarlar',
  shortDescription: 'Mavic 3 uyumlu',
};
const caseCover = { ...bag, id: 'case', sku: 'SKU-4', slug: 'kilif', series: 'Kılıflar', shortDescription: 'DJI Mini uyumlu' };

describe('CatalogRepository search', () => {
  it('ranks matches before pagination and calculates facets from the matching catalog', async () => {
    findMany.mockResolvedValueOnce([bag, pack, caseCover, drone]).mockResolvedValueOnce([pack, drone]);
    const response = await new CatalogRepository().listProducts({ search: 'dji mavic 3', page: 1, limit: 2 });

    expect(response.items.map(({ id }) => id)).toEqual(['drone', 'pack']);
    expect(response.total).toBe(3);
    expect(response.availableFilters.series).toEqual([
      { value: 'Aksesuarlar', count: 1 },
      { value: 'Mavic Serisi', count: 2 },
    ]);
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { isPublished: true, id: { in: ['drone', 'pack'] } },
    }));
  });

  it('keeps private quote prices out of the public range and returns quote rows after priced rows', async () => {
    const quote = { ...bag, isPurchasable: false, price: 30_000 };
    findMany.mockClear();
    count.mockImplementation(async (input) => input.where.isPurchasable ? 1 : 2);
    findMany.mockResolvedValueOnce([drone, quote]).mockResolvedValueOnce([drone]).mockResolvedValueOnce([quote]);

    const results = await new CatalogRepository().listProducts({ sort: 'price-desc', page: 1, limit: 2 });

    expect(results.items.map((product) => product.id)).toEqual([drone.id, quote.id]);
    expect(results.availableFilters.priceRange).toEqual({ min: 1000, max: 1000 });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isPublished: true, isPurchasable: false }, orderBy: { id: 'asc' }, take: 1,
    }));
  });

  it('limits active price filters to online sales', async () => {
    findMany.mockClear().mockResolvedValue([]);
    count.mockResolvedValue(0);

    await new CatalogRepository().listProducts({ maxPrice: 1000, page: 1, limit: 10 });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isPublished: true, isPurchasable: true, price: { lte: 1000 } },
    }));
  });
});
