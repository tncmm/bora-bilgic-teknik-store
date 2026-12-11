import { normalizeCatalogBrand } from '@bora/types';
import { Prisma } from '@prisma/client';

import { prisma } from '../../db/prisma.js';
import { createCatalogMatcher } from './catalog-search.js';

const includeProduct = {
  category: true,
  images: true,
  specs: true,
} satisfies Prisma.ProductInclude;

const filterProductSelect = { brand: true, series: true, featureTags: true, price: true, isPurchasable: true } satisfies Prisma.ProductSelect;

type FilterProduct = Prisma.ProductGetPayload<{ select: typeof filterProductSelect }>;

function getBrandOptions(products: FilterProduct[]) {
  const brands = new Map<string, { count: number; labels: Map<string, number> }>();

  for (const { brand } of products) {
    const value = normalizeCatalogBrand(brand);
    if (!value) continue;

    const option = brands.get(value) ?? { count: 0, labels: new Map<string, number>() };
    const label = brand.trim().normalize('NFC');
    option.count += 1;
    option.labels.set(label, (option.labels.get(label) ?? 0) + 1);
    brands.set(value, option);
  }

  return Array.from(brands, ([value, { count, labels }]) => {
    const [[label]] = [...labels].sort(([left, leftCount], [right, rightCount]) => rightCount - leftCount || left.localeCompare(right, 'tr'));
    return { value, label, count };
  }).sort((left, right) => left.label.localeCompare(right.label, 'tr'));
}

function getAvailableFilters(products: FilterProduct[], brandProducts: FilterProduct[]) {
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
    brands: getBrandOptions(brandProducts),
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
  brands?: string[];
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

function matchesSeriesAndFeatures(product: FilterProduct, filters: Pick<CatalogQuery, 'series' | 'features'>) {
  return (!filters.series || filters.series === product.series)
    && (!filters.features || filters.features.every((feature) => product.featureTags.includes(feature)));
}

export class CatalogRepository {
  private buildWhere(filters: Omit<CatalogQuery, 'page' | 'limit' | 'sort' | 'search' | 'brands'>) {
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
    const { page, limit, sort, search, brands, ...whereFilters } = filters;
    const baseWhere = this.buildWhere(whereFilters);
    const filterBaseWhere = this.buildWhere({
      ...whereFilters,
      series: undefined,
      features: undefined,
    });
    const orderBy: Prisma.ProductOrderByWithRelationInput[] = [...this.getOrderBy(sort), { id: 'asc' }];
    const offset = (page - 1) * limit;
    const priceSort = sort === 'price-asc' || sort === 'price-desc';
    const selectedBrands = new Set(brands);
    const matchesBrand = (product: FilterProduct) => selectedBrands.size === 0 || selectedBrands.has(normalizeCatalogBrand(product.brand));

    if (search) {
      const candidates = await prisma.product.findMany({
        where: filterBaseWhere,
        orderBy,
        select: {
          ...filterProductSelect,
          id: true,
          name: true,
          sku: true,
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
      const matchesBeforeBrand = searchResults.filter(({ product }) => matchesSeriesAndFeatures(product, whereFilters));
      let results = matchesBeforeBrand.filter(({ product }) => matchesBrand(product));
      if (!sort || sort === 'relevance') results.sort((left, right) => right.score - left.score);
      if (priceSort) {
        const quotes = results.filter(({ product }) => !product.isPurchasable);
        quotes.sort((left, right) => left.product.id.localeCompare(right.product.id));
        results = [...results.filter(({ product }) => product.isPurchasable), ...quotes];
      }

      const pageProducts = results.slice(offset, offset + limit).map(({ product }) => product);
      const ids = pageProducts.map((product) => product.id);
      const products = ids.length ? await prisma.product.findMany({
        where: {
          ...baseWhere,
          id: { in: ids },
          ...(selectedBrands.size ? { brand: { in: [...new Set(pageProducts.map((product) => product.brand))] } } : {}),
        },
        include: includeProduct,
      }) : [];
      const productsById = new Map(products.map((product) => [product.id, product]));

      return {
        items: ids.flatMap((id) => productsById.get(id) ?? []),
        total: results.length,
        availableFilters: getAvailableFilters(
          searchResults.map(({ product }) => product).filter(matchesBrand),
          matchesBeforeBrand.map(({ product }) => product),
        ),
      };
    }

    const filterProductsRequest = Promise.resolve(prisma.product.findMany({ where: filterBaseWhere, select: filterProductSelect }));
    // Use the original stored brands for the database predicate, including legacy whitespace and casing.
    const brandProducts = selectedBrands.size ? (await filterProductsRequest).filter(matchesBrand) : undefined;
    const where = brandProducts ? { ...baseWhere, brand: { in: [...new Set(brandProducts.map((product) => product.brand))] } } : baseWhere;
    const [items, total, filterProducts] = await Promise.all([
      priceSort && !baseWhere.isPurchasable ? this.listByPrice(where, orderBy, offset, limit) : prisma.product.findMany({
        where,
        include: includeProduct,
        orderBy,
        skip: offset,
        take: limit,
      }),
      prisma.product.count({ where }),
      filterProductsRequest,
    ]);

    return {
      items,
      total,
      availableFilters: getAvailableFilters(
        brandProducts ?? filterProducts,
        filterProducts.filter((product) => matchesSeriesAndFeatures(product, whereFilters)),
      ),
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
