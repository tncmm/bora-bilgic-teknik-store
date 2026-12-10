import { Prisma } from '@prisma/client';

import { prisma } from '../../db/prisma.js';
import { createCatalogMatcher } from './catalog-search.js';

const includeProduct = {
  category: true,
  images: true,
  specs: true,
} satisfies Prisma.ProductInclude;

const filterProductSelect = { series: true, featureTags: true, price: true, isPurchasable: true } satisfies Prisma.ProductSelect;

type FilterProduct = Prisma.ProductGetPayload<{ select: typeof filterProductSelect }>;

function getAvailableFilters(products: FilterProduct[]) {
  const series = new Map<string, number>();
  const features = new Map<string, number>();
  let min = Infinity;
  let max = -Infinity;

  for (const product of products) {
    if (product.series) series.set(product.series, (series.get(product.series) ?? 0) + 1);
    for (const feature of product.featureTags) {
      features.set(feature, (features.get(feature) ?? 0) + 1);
    }
    if (product.isPurchasable && product.price !== null) {
      const price = Number(product.price);
      min = Math.min(min, price);
      max = Math.max(max, price);
    }
  }

  return {
    series: Array.from(series, ([value, count]) => ({ value, count })),
    features: Array.from(features, ([value, count]) => ({ value, count })),
    priceRange: min === Infinity ? { min: 0, max: 0 } : { min, max },
  };
}

function resolveSectionSlugs(section?: string) {
  if (!section) return undefined;

  const aliases: Record<string, string[]> = {
    'camera-drones': ['drone'],
    handheld: ['gimbal', 'aksiyon-kamera', 'aksesuar'],
    enterprise: ['kurumsal'],
    drone: ['drone'],
    gimbal: ['gimbal'],
    'aksiyon-kamera': ['aksiyon-kamera'],
    aksesuar: ['aksesuar'],
    kurumsal: ['kurumsal'],
  };

  return aliases[section] ?? [section];
}

export interface CatalogQuery {
  section?: string;
  series?: string;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  features?: string[];
  sort?: string;
  page: number;
  limit: number;
  onlyPurchasable?: boolean;
  onlyBestseller?: boolean;
}

export class CatalogRepository {
  private buildWhere(filters: Omit<CatalogQuery, 'page' | 'limit' | 'sort' | 'search'>) {
    const sectionSlugs = resolveSectionSlugs(filters.section);

    return {
      isPublished: true,
      ...(sectionSlugs?.length ? { category: { slug: { in: sectionSlugs } } } : {}),
      ...(filters.series ? { series: filters.series } : {}),
      ...(typeof filters.minPrice === 'number' || typeof filters.maxPrice === 'number'
        ? {
            isPurchasable: true,
            price: {
              ...(typeof filters.minPrice === 'number' ? { gte: filters.minPrice } : {}),
              ...(typeof filters.maxPrice === 'number' ? { lte: filters.maxPrice } : {}),
            },
          }
        : {}),
      ...(filters.features?.length ? { featureTags: { hasEvery: filters.features } } : {}),
      ...(filters.onlyPurchasable ? { isPurchasable: true } : {}),
      ...(filters.onlyBestseller ? { isBestseller: true } : {}),
    } satisfies Prisma.ProductWhereInput;
  }

  private getOrderBy(sort?: string): Prisma.ProductOrderByWithRelationInput[] {
    switch (sort) {
      case 'price-asc':
        return [{ price: 'asc' }];
      case 'price-desc':
        return [{ price: 'desc' }];
      case 'rating':
        return [{ ratingAverage: 'desc' }, { reviewCount: 'desc' }];
      default:
        return [{ isPurchasable: 'desc' }, { createdAt: 'desc' }];
    }
  }

  private async listByPrice(where: Prisma.ProductWhereInput, orderBy: Prisma.ProductOrderByWithRelationInput[], offset: number, limit: number) {
    const pricedWhere = { ...where, isPurchasable: true };
    const pricedCount = await prisma.product.count({ where: pricedWhere });
    const pricedLimit = Math.min(limit, Math.max(0, pricedCount - offset));
    const [priced, quotes] = await Promise.all([
      pricedLimit > 0 ? prisma.product.findMany({ where: pricedWhere, include: includeProduct, orderBy, skip: offset, take: pricedLimit }) : [],
      pricedLimit < limit ? prisma.product.findMany({
        where: { ...where, isPurchasable: false },
        include: includeProduct,
        orderBy: { id: 'asc' },
        skip: Math.max(0, offset - pricedCount),
        take: limit - pricedLimit,
      }) : [],
    ]);
    return [...priced, ...quotes];
  }

  async listProducts(filters: CatalogQuery) {
    const { page, limit, sort, search, ...whereFilters } = filters;
    const where = this.buildWhere(whereFilters);
    const filterBaseWhere = this.buildWhere({
      ...whereFilters,
      series: undefined,
      features: undefined,
    });
    const orderBy: Prisma.ProductOrderByWithRelationInput[] = [...this.getOrderBy(sort), { id: 'asc' }];
    const offset = (page - 1) * limit;
    const priceSort = sort === 'price-asc' || sort === 'price-desc';

    if (search) {
      const candidates = await prisma.product.findMany({
        where: filterBaseWhere,
        orderBy,
        select: {
          ...filterProductSelect,
          id: true,
          name: true,
          sku: true,
          brand: true,
          slug: true,
          shortDescription: true,
          description: true,
        },
      });
      const match = createCatalogMatcher(search);
      const searchResults = candidates.flatMap((product) => {
        const score = match(product);
        return score === null ? [] : [{ product, score }];
      });
      let results = searchResults.filter(({ product }) =>
        (!whereFilters.series || whereFilters.series === product.series)
        && (!whereFilters.features || whereFilters.features.every((feature) => product.featureTags.includes(feature))),
      );
      if (!sort || sort === 'relevance') results.sort((left, right) => right.score - left.score);
      if (priceSort) {
        const quotes = results.filter(({ product }) => !product.isPurchasable);
        quotes.sort((left, right) => left.product.id.localeCompare(right.product.id));
        results = [...results.filter(({ product }) => product.isPurchasable), ...quotes];
      }

      const ids = results.slice(offset, offset + limit).map(({ product }) => product.id);
      const products = ids.length ? await prisma.product.findMany({
        where: { ...where, id: { in: ids } },
        include: includeProduct,
      }) : [];
      const productsById = new Map(products.map((product) => [product.id, product]));

      return {
        items: ids.flatMap((id) => productsById.get(id) ?? []),
        total: results.length,
        availableFilters: getAvailableFilters(searchResults.map(({ product }) => product)),
      };
    }

    const [items, total, filterProducts] = await Promise.all([
      priceSort && !where.isPurchasable ? this.listByPrice(where, orderBy, offset, limit) : prisma.product.findMany({
        where,
        include: includeProduct,
        orderBy,
        skip: offset,
        take: limit,
      }),
      prisma.product.count({ where }),
      prisma.product.findMany({
        where: filterBaseWhere,
        select: filterProductSelect,
      }),
    ]);

    return {
      items,
      total,
      availableFilters: getAvailableFilters(filterProducts),
    };
  }

  findProductBySlug(slug: string) {
    return prisma.product.findFirst({
      where: { slug, isPublished: true },
      include: includeProduct,
    });
  }

  listCategories() {
    return prisma.category.findMany({
      include: {
        products: {
          where: {
            isPublished: true,
          },
          select: {
            series: true,
            featureTags: true,
          },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }
}
