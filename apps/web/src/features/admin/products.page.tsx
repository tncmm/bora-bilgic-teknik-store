import { Button, EmptyState } from '@bora/ui';
import type { Category, Product } from '@bora/types';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { useSession } from '../../app/providers/SessionProvider';
import { useToast } from '../../app/providers/ToastProvider';
import { api } from '../../shared/api/client';
import { AdminIcon } from '../../shared/components/AdminIcon';
import { formatCurrency } from '../../shared/lib/format';
import { translateCategoryName } from '../../shared/lib/i18n';
import { AdminSearch, ProductThumbnail } from './admin-ui';
import { normalizeAdminSearch, withAdminFilter } from './search';

export function AdminProductsPage() {
  const { token } = useSession();
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyProducts, setBusyProducts] = useState<Set<string>>(new Set());
  const search = params.get('ara') ?? '';
  const categoryId = params.get('kategori') ?? '';
  const stock = params.get('stok');
  const stockFilter = stock === 'az' || stock === 'yok' ? stock : '';

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [nextProducts, nextCategories] = await Promise.all([api.getAdminProducts(token), api.getAdminCategories(token)]);
      setProducts(nextProducts);
      setCategories(nextCategories);
    } catch (error) {
      setLoadError((error as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void Promise.resolve().then(loadData);
  }, [loadData]);

  const query = normalizeAdminSearch(search);
  const visibleProducts = products.filter((product) =>
    (!query || normalizeAdminSearch(`${product.name} ${product.sku}`).includes(query)) &&
    (!categoryId || product.categoryId === categoryId) &&
    (!stockFilter || (stockFilter === 'az' ? product.stock <= 3 : product.stock === 0)),
  );
  const filtersActive = Boolean(search || categoryId || stockFilter);

  function updateFilter(name: string, value: string) {
    setParams((current) => withAdminFilter(current, name, value), { replace: true });
  }

  async function updateProduct(product: Product, action: 'sale' | 'bestseller') {
    if (!token || busyProducts.has(product.id)) return;
    setBusyProducts((current) => new Set(current).add(product.id));
    try {
      const updated = action === 'sale'
        ? await api.updateSaleStatus(token, product.id, !product.isPurchasable)
        : await api.updateBestsellerStatus(token, product.id, !product.isBestseller);
      setProducts((current) => current.map((item) => item.id === updated.id ? updated : item));
      const title = action === 'sale'
        ? updated.isPurchasable ? 'Satış açıldı' : 'Ürün teklif moduna alındı'
        : updated.isBestseller ? 'Çok satan olarak işaretlendi' : 'Çok satan işareti kaldırıldı';
      showToast({ tone: 'success', title, description: product.name });
    } catch (error) {
      showToast({ tone: 'error', title: 'Ürün güncellenemedi', description: (error as Error).message });
    } finally {
      setBusyProducts((current) => {
        const next = new Set(current);
        next.delete(product.id);
        return next;
      });
    }
  }

  return (
    <div className="admin-page">
      <header className="admin-headline">
        <div>
          <h1>Ürünler</h1>
          <p>Kataloğunuzu, stok durumunu ve satış seçeneklerini yönetin.</p>
        </div>
        <Link className="ui-button ui-button--primary" to="/admin/urunler/yeni"><AdminIcon name="plus" /> Yeni ürün</Link>
      </header>

      <section aria-busy={loading} aria-label="Ürün kataloğu" className="admin-card admin-card--flush">
        <div className="admin-toolbar">
          <div className="admin-toolbar__filters">
            <AdminSearch aria-label="Ürün ara" onChange={(event) => updateFilter('ara', event.target.value)} placeholder="Ürün adı veya SKU" value={search} />
            <select aria-label="Kategoriye göre filtrele" className="ui-select" onChange={(event) => updateFilter('kategori', event.target.value)} value={categoryId}>
              <option value="">Tüm kategoriler</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>{translateCategoryName('tr', category.slug, category.name)}</option>
              ))}
            </select>
            <select aria-label="Stoğa göre filtrele" className="ui-select" onChange={(event) => updateFilter('stok', event.target.value)} value={stockFilter}>
              <option value="">Tüm stoklar</option>
              <option value="az">Kritik stok (0–3)</option>
              <option value="yok">Tükenenler</option>
            </select>
          </div>
          {filtersActive ? (
            <button className="ui-button ui-button--ghost" onClick={() => setParams({}, { replace: true })} type="button">Filtreleri temizle</button>
          ) : null}
        </div>

        {loading ? (
          <p className="admin-loading" role="status">Ürünler yükleniyor…</p>
        ) : loadError ? (
          <div className="admin-list-message" role="alert">
            <EmptyState description={loadError} title="Ürünler yüklenemedi" />
            <Button onClick={() => void loadData()} variant="secondary">Tekrar dene</Button>
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="admin-list-message">
            <EmptyState
              description={filtersActive ? 'Aramayı veya filtreleri değiştirin.' : 'Kataloğa eklediğiniz ürünler burada görünecek.'}
              title={filtersActive ? 'Ürün bulunamadı' : 'Henüz ürün yok'}
            />
            {filtersActive ? null : <Link className="ui-button ui-button--primary" to="/admin/urunler/yeni"><AdminIcon name="plus" /> Yeni ürün</Link>}
          </div>
        ) : (
          <>
            <p aria-live="polite" className="admin-result-count">{visibleProducts.length === products.length ? `${products.length} ürün` : `${products.length} üründen ${visibleProducts.length} tanesi`}</p>
            <div className="admin-table admin-table--flat admin-products-table">
              <table aria-label="Ürünler" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">Ürün</th>
                    <th role="columnheader" scope="col">Kategori</th>
                    <th role="columnheader" scope="col">Fiyat</th>
                    <th role="columnheader" scope="col">Stok</th>
                    <th role="columnheader" scope="col">Yayın ve satış</th>
                    <th role="columnheader" scope="col">Çok satan</th>
                    <th className="admin-cell-actions" role="columnheader" scope="col">İşlemler</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {visibleProducts.map((product) => {
                    const editPath = `/admin/urunler/${product.id}`;
                    const busy = busyProducts.has(product.id);
                    return (
                      <tr key={product.id} role="row">
                        <td className="admin-products-table__name" role="cell">
                          <Link className="admin-product-link" to={editPath}>
                            <ProductThumbnail product={product} />
                            <span className="admin-row-title"><strong>{product.name}</strong><small>{product.sku}</small></span>
                          </Link>
                        </td>
                        <td data-label="Kategori" role="cell">{translateCategoryName('tr', product.category.slug, product.category.name)}</td>
                        <td data-label="Fiyat" role="cell">{product.price === null ? 'Teklif üzerine' : formatCurrency(product.price, 'tr')}</td>
                        <td data-label="Stok" role="cell">
                          <span className={product.stock === 0 ? 'order-badge order-badge--payment-failed' : product.stock <= 3 ? 'order-badge order-badge--payment-pending' : 'order-badge order-badge--payment-paid'}>
                            {product.stock === 0 ? 'Tükendi' : `${product.stock} adet`}
                          </span>
                        </td>
                        <td data-label="Yayın ve satış" role="cell">
                          <div className="admin-row-title">
                            <strong>{product.isPublished ? 'Yayında' : 'Yayında değil'}</strong>
                            <small>{product.isPurchasable ? 'Online satış' : 'Teklif üzerine'}</small>
                          </div>
                        </td>
                        <td data-label="Çok satan" role="cell">
                          <label className="admin-product-switch">
                            <input aria-label={`${product.name} çok satan`} checked={product.isBestseller} disabled={busy} onChange={() => void updateProduct(product, 'bestseller')} type="checkbox" />
                            <span aria-hidden="true" className="admin-switch" />
                            <span aria-hidden="true">{product.isBestseller ? 'Evet' : 'Hayır'}</span>
                          </label>
                        </td>
                        <td className="admin-cell-actions" role="cell">
                          <div className="admin-table__actions">
                            <Link className="ui-button ui-button--secondary" to={editPath}>Düzenle</Link>
                            {!product.isPurchasable && product.price === null ? (
                              <Link className="ui-button ui-button--ghost" to={editPath}>Fiyat gir</Link>
                            ) : (
                              <Button disabled={busy} onClick={() => void updateProduct(product, 'sale')} variant="ghost">
                                {product.isPurchasable ? 'Teklife al' : 'Satışı aç'}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
