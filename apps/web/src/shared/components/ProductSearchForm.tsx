import { Button } from '@bora/ui';
import type { FormEvent } from 'react';

export function ProductSearchForm({
  initialQuery = '',
  autoFocus = false,
  label = 'Katalog araması',
  onSearch,
}: {
  initialQuery?: string;
  autoFocus?: boolean;
  label?: string;
  onSearch: (query: string) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('search') ?? '');
    onSearch(query.trim().replace(/\s+/g, ' '));
  }

  return (
    <form aria-label={label} className="dji-product-search" onSubmit={submit} role="search">
      <input
        aria-label="Ürün ara"
        autoFocus={autoFocus}
        className="ui-input"
        defaultValue={initialQuery}
        key={initialQuery}
        maxLength={120}
        name="search"
        placeholder="Ürün adı, marka, model veya SKU"
        type="search"
      />
      <Button type="submit" variant="secondary">Ara</Button>
    </form>
  );
}
