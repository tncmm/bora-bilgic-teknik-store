export interface SearchableProduct {
  name: string;
  sku: string;
  brand: string;
  slug: string;
  series: string | null;
  shortDescription: string;
  description: string;
  featureTags: string[];
}

function normalize(value: string) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/\p{M}/gu, '')
    .replace(/(\p{L})(\p{N})/gu, '$1 $2')
    .replace(/(\p{N})(\p{L})/gu, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function wordMatch(term: string, words: string[]) {
  if (words.includes(term)) return 3;
  if (term.length >= 2 && words.some((word) => word.startsWith(term))) return 2;
  return 0;
}

function hasSmallTypo(term: string, word: string) {
  if (Math.abs(term.length - word.length) > 1) return false;

  const shorter = term.length <= word.length ? term : word;
  const longer = term.length <= word.length ? word : term;
  let index = 0;
  while (index < shorter.length && shorter[index] === longer[index]) index++;

  if (shorter.length < longer.length) return shorter.slice(index) === longer.slice(index + 1);
  if (shorter.slice(index + 1) === longer.slice(index + 1)) return true;
  return shorter[index] === longer[index + 1]
    && shorter[index + 1] === longer[index]
    && shorter.slice(index + 2) === longer.slice(index + 2);
}

export function createCatalogMatcher(search: string) {
  const query = normalize(search);
  const compactQuery = query.replaceAll(' ', '');
  const terms = [...new Set(query.split(' ').filter(Boolean))];

  return (product: SearchableProduct): number | null => {
    if (!terms.length) return null;

    const name = normalize(product.name);
    const sku = normalize(product.sku);
    const compactSku = sku.replaceAll(' ', '');
    if (compactSku === compactQuery) return 10_000;
    if (name === query) return 9_000;

    const primary = `${name} ${sku}`.split(' ');
    const identifiers = normalize(`${product.brand} ${product.series ?? ''} ${product.slug}`).split(' ');
    const skuPrefix = compactQuery.length >= 3 && compactSku.startsWith(compactQuery);
    let details: string[] | undefined;
    let score = name.startsWith(`${query} `) || skuPrefix ? 30 : 0;

    for (const term of terms) {
      const identifierScore = Math.max(wordMatch(term, primary) * 8, wordMatch(term, identifiers) * 4);
      if (identifierScore > 0) {
        score += identifierScore;
        continue;
      }

      details ??= normalize(`${product.shortDescription} ${product.description.replace(/<[^>]*>/g, ' ')} ${product.featureTags.join(' ')}`).split(' ');
      const detailScore = wordMatch(term, details);
      if (detailScore > 0) {
        score += detailScore;
        continue;
      }

      if (skuPrefix) continue;
      if (!/^[a-z]{5,}$/.test(term) || ![...primary, ...identifiers].some((word) => hasSmallTypo(term, word))) return null;

      // Keep typo matches below products that match every term literally.
      score -= 1000;
    }

    return score;
  };
}
