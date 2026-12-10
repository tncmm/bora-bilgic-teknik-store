import { describe, expect, it } from 'vitest';

import { createCatalogMatcher, type SearchableProduct } from './catalog-search.js';

const product: SearchableProduct = {
  name: 'DJI Mini 4 Pro Akıllı Uçuş Kiti',
  brand: 'DJI',
  sku: 'CP.MA-00732.01',
  slug: 'dji-mini-4-pro-akilli-ucus-kiti',
  series: 'Mini Serisi',
  shortDescription: 'Yedek pil',
  description: '<p>Katlanır gövde</p>',
  featureTags: ['Engel algılama'],
};

describe('catalog search', () => {
  it.each(['  AKILLI   UÇUŞ ', 'ucus mini4', 'DİJİTAL'])('normalizes case, accents and model spacing in %j', (query) => {
    expect(createCatalogMatcher(query)({ ...product, featureTags: [...product.featureTags, 'Dijital'] })).not.toBeNull();
  });

  it('ranks an exact SKU above a product mentioning that code in its description', () => {
    const match = createCatalogMatcher('cpma0073201');
    const other = { ...product, sku: 'OTHER-100', description: 'CPMA0073201 uyumlu' };

    expect(match(product)).toBeGreaterThan(match(other) ?? Infinity);
  });

  it('ranks a model name before accessories and permits small typing errors', () => {
    const drone = { ...product, name: 'DJI Mavic 3 Pro', slug: 'dji-mavic-3-pro' };
    const accessory = { ...product, shortDescription: 'Mavic 3 Pro ile uyumlu' };
    const match = createCatalogMatcher('mavic 3 pro');

    expect(match(drone)).toBeGreaterThan(match(accessory) ?? Infinity);
    expect(createCatalogMatcher('mavci 3 pro')(drone)).not.toBeNull();
    expect(createCatalogMatcher('mavic 4 pro')(drone)).toBeNull();
  });

  it('supports word prefixes and requires each query term to match', () => {
    expect(createCatalogMatcher('dji katlan göv')(product)).not.toBeNull();
    expect(createCatalogMatcher('dji olmayan')(product)).toBeNull();
    expect(createCatalogMatcher('%_')(product)).toBeNull();
  });
});
