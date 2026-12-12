import { Button, EmptyState } from '@bora/ui';
import type { DashboardMetrics, Order, Product } from '@bora/types';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { useSession } from '../../app/providers/SessionProvider';
import { api } from '../../shared/api/client';
import { AdminIcon, type AdminIconName } from '../../shared/components/AdminIcon';
import { formatCurrency, formatDate } from '../../shared/lib/format';
import { translateCategoryName, translatePaymentStatus } from '../../shared/lib/i18n';
import { ProductThumbnail } from './admin-ui';

type AdminOrder = Order & { customer: string; email: string };

const LOW_STOCK_THRESHOLD = 3;
const count = new Intl.NumberFormat('tr-TR');

export function AdminDashboardPage() {
  const { token } = useSession();
  const [data, setData] = useState<{ metrics: DashboardMetrics; products: Product[]; orders: AdminOrder[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;

    let active = true;
    void Promise.all([
      api.getAdminDashboard(token),
      api.getAdminProducts(token),
      api.getAdminOrders(token),
    ]).then(([metrics, products, orders]) => {
      if (!active) return;
      setData({ metrics, products, orders });
      setError(null);
    }).catch((nextError: Error) => {
      if (active) setError(nextError.message);
    });
    return () => { active = false; };
  }, [attempt, token]);

  const metrics = data?.metrics;
  const orders = data?.orders.filter((order) => !order.isAttemptReview) ?? [];
  const lowStockProducts = (data?.products ?? [])
    .filter((product) => product.stock <= LOW_STOCK_THRESHOLD)
    .sort((a, b) => a.stock - b.stock)
    .slice(0, 6);
  const recentOrders = orders.slice(0, 5);
  const paidOrders = metrics?.paidOrders ?? orders.filter((order) => ['paid', 'partially_refunded', 'refunded'].includes(order.paymentStatus)).length;
  const pendingRefunds = metrics?.pendingRefundRequests ?? orders.reduce((total, order) => total + (order.refunds?.filter((refund) => refund.status === 'pending').length ?? 0), 0);

  const cards: { title: string; value: string; hint: string; icon: AdminIconName; tone: string; to: string }[] = [
    { title: 'Toplam satış', value: formatCurrency(metrics?.totalSales ?? 0, 'tr'), hint: 'Ödemesi tamamlanan siparişler', icon: 'sales', tone: 'green', to: '/admin/siparisler' },
    { title: 'Toplam sipariş', value: count.format(metrics?.totalOrders ?? orders.length), hint: 'Tüm sipariş kayıtları', icon: 'orders', tone: 'blue', to: '/admin/siparisler' },
    { title: 'Ödenen siparişler', value: count.format(paidOrders), hint: 'Ödemesi alınan siparişler', icon: 'check', tone: 'purple', to: '/admin/siparisler?odeme=alindi' },
    { title: 'Yeni siparişler', value: count.format(metrics?.newOrders ?? 0), hint: 'İşlem bekleyen siparişler', icon: 'clock', tone: 'amber', to: '/admin/siparisler?islem=yeni' },
    { title: 'Toplam stok', value: count.format(metrics?.activeInventory ?? 0), hint: 'Envanterdeki toplam adet', icon: 'products', tone: 'blue', to: '/admin/urunler' },
    { title: 'Bekleyen iadeler', value: count.format(pendingRefunds), hint: 'Onay bekleyen iade talepleri', icon: 'refund', tone: 'rose', to: '/admin/siparisler?islem=iade' },
  ];

  return (
    <div className="admin-page admin-dashboard">
      <header className="admin-headline">
        <div>
          <h1>Genel bakış</h1>
          <p>Satışları, son siparişleri ve kritik stokları takip edin.</p>
        </div>
        <div className="admin-headline__actions">
          <Link className="ui-button ui-button--primary" to="/admin/urunler/yeni">
            <AdminIcon name="plus" /> Yeni ürün
          </Link>
        </div>
      </header>

      {error ? (
        <div className="admin-alert-error admin-alert-error--actions" role="alert">
          <span>Genel bakış yüklenemedi. {error}</span>
          <Button onClick={() => { setError(null); setAttempt((current) => current + 1); }} variant="secondary">Tekrar dene</Button>
        </div>
      ) : null}

      <section aria-busy={!data && !error} aria-label="Mağaza göstergeleri" className="admin-metric-grid">
        {cards.map((card) => (
          <Link className="admin-metric" key={card.title} to={card.to}>
            <div className="admin-metric__top">
              <span className={`admin-metric__icon admin-metric__icon--${card.tone}`}><AdminIcon name={card.icon} /></span>
              <AdminIcon name="arrow" />
            </div>
            <span className="admin-metric__label">{card.title}</span>
            <strong>{data ? card.value : '—'}</strong>
            <span className="admin-metric__hint">{card.hint}</span>
          </Link>
        ))}
      </section>

      {data ? (
        <div className="admin-dashboard-columns">
          <section className="admin-card admin-card--flush">
            <header className="admin-card__head admin-card__head--row">
              <div>
                <h2>Son siparişler</h2>
                <p>En yeni sipariş kayıtları</p>
              </div>
              <Link className="admin-text-link" to="/admin/siparisler">Tümünü gör <AdminIcon name="arrow" /></Link>
            </header>
            {recentOrders.length === 0 ? (
              <EmptyState description="Yeni siparişler burada görünecek." title="Henüz sipariş yok" />
            ) : (
              <ul className="admin-dashboard-list">
                {recentOrders.map((order) => (
                  <li key={order.id}>
                    <Link className="admin-dashboard-order" to={`/admin/siparisler?ara=${encodeURIComponent(order.orderNumber)}`}>
                      <span className="admin-order-symbol"><AdminIcon name="orders" /></span>
                      <div className="admin-row-title">
                        <strong>{order.orderNumber}</strong>
                        <small>{order.customer} · {formatDate(order.createdAt, 'tr')}</small>
                      </div>
                      <div className="admin-dashboard-order__amount">
                        <strong>{formatCurrency(order.total, 'tr')}</strong>
                        <span className={`order-badge order-badge--payment-${order.paymentStatus}`}>
                          {translatePaymentStatus('tr', order.paymentStatus)}
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="admin-card admin-card--flush">
            <header className="admin-card__head admin-card__head--row">
              <div>
                <h2>Stok uyarıları</h2>
                <p>{LOW_STOCK_THRESHOLD} adet ve altındaki ürünler</p>
              </div>
              <Link className="admin-text-link" to="/admin/urunler?stok=az">Ürünlere git <AdminIcon name="arrow" /></Link>
            </header>
            {lowStockProducts.length === 0 ? (
              <EmptyState description="Düşük stoklu ürünler burada görünecek." title="Kritik stokta ürün yok" />
            ) : (
              <ul className="admin-dashboard-list">
                {lowStockProducts.map((product) => (
                  <li key={product.id}>
                    <Link className="admin-lowstock-row" to={`/admin/urunler/${product.id}`}>
                      <ProductThumbnail product={product} />
                      <div className="admin-row-title">
                        <strong>{product.name}</strong>
                        <small>{translateCategoryName('tr', product.category.slug, product.category.name)}</small>
                      </div>
                      <span className={product.stock === 0 ? 'order-badge order-badge--payment-failed' : 'order-badge order-badge--payment-pending'}>
                        {product.stock === 0 ? 'Tükendi' : `${product.stock} adet`}
                      </span>
                      <AdminIcon name="chevron" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : !error ? <p className="admin-loading" role="status">Genel bakış yükleniyor…</p> : null}
    </div>
  );
}
