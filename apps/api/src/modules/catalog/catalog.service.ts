import { normalizeCatalogBrand } from '@bora/types';
import { z } from 'zod';

import { serializeCategory, serializeProduct } from '../../lib/serializers.js';
import { AppError } from '../../lib/app-error.js';
import { CatalogRepository } from './catalog.repository.js';

const querySchema = z.object({
  category: z.string().optional(),
  section: z.string().optional(),
  brand: z.union([z.string(), z.array(z.string())]).optional(),
  series: z.string().optional(),
  search: z.string().trim().max(120).optional(),
  minPrice: z.coerce.number().optional(),
  maxPrice: z.coerce.number().optional(),
  features: z.string().optional(),
  sort: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(24).default(6),
  saleMode: z.enum(['purchasable', 'all']).optional(),
  bestseller: z.string().optional(),
});

export class CatalogService {
  constructor(private readonly repository = new CatalogRepository()) {}

  async listProducts(query: unknown) {
    const data = querySchema.parse(query);
    const brands = typeof data.brand === 'string' ? [data.brand] : data.brand;
    const response = await this.repository.listProducts({
      section: data.section ?? data.category,
      brands: brands && [...new Set(brands.map(normalizeCatalogBrand).filter(Boolean))],
      series: data.series,
      search: data.search,
      minPrice: data.minPrice,
      maxPrice: data.maxPrice,
      features: data.features?.split(',').map((item) => item.trim()).filter(Boolean),
      sort: data.sort,
      page: data.page,
      limit: data.limit,
      onlyPurchasable: data.saleMode === 'purchasable',
      onlyBestseller: data.bestseller === 'true',
    });

    return {
      items: response.items.map((product) => serializeProduct(product)),
      total: response.total,
      page: data.page,
      limit: data.limit,
      availableFilters: {
        ...response.availableFilters,
        sorts: [...(data.search ? ['relevance'] : []), 'newest', 'price-asc', 'price-desc', 'rating'],
      },
    };
  }

  async getProduct(slug: string) {
    const product = await this.repository.findProductBySlug(slug);

    if (!product) {
      throw new AppError('Urun bulunamadi.', 404);
    }

    return serializeProduct(product);
  }

  async listCategories() {
    const categories = await this.repository.listCategories();
    return categories.map(serializeCategory);
  }
}
