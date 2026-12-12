import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError } from '../../lib/app-error.js';
import { sendMail } from '../../lib/mail/transport.js';
import { requestRefund } from '../../lib/paytr.js';
import { AdminService } from './admin.service.js';

vi.mock('../../lib/mail/transport.js', () => ({
  isMailConfigured: vi.fn(() => true),
  sendMail: vi.fn(async () => undefined),
}));

vi.mock('../../lib/paytr.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/paytr.js')>(),
  requestRefund: vi.fn(),
}));

describe('AdminService', () => {
  it('creates a quote-only product without a price and requires one to enable online sales', async () => {
    const payload = {
      name: 'Demo Product', slug: 'demo-product', brand: 'DJI', categoryId: 'category-1',
      shortDescription: 'Kisa aciklama', description: 'Bu daha detayli bir aciklamadir.', sku: 'SKU-001',
      stock: 1, isPublished: true, isPurchasable: false,
      images: [{ url: 'https://example.com/image.jpg', alt: 'Demo image', isPrimary: true, kind: 'image' }],
      specs: [{ name: 'Sensor', value: '1 inch' }],
    };
    const product = { ...payload, id: 'product-1', price: null, category: { id: 'category-1', name: 'Drone', slug: 'drone' } };
    const repository = {
      createProduct: vi.fn().mockResolvedValue(product),
      getProduct: vi.fn().mockResolvedValue(product),
      updateProduct: vi.fn().mockResolvedValue({ ...product, price: 100, isPurchasable: true }),
    };
    const service = new AdminService(repository as any);

    await expect(service.createProduct(payload)).resolves.toMatchObject({ price: null, isPurchasable: false });
    await expect(service.createProduct({ ...payload, isPurchasable: true })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.updateSaleStatus('product-1', { isPurchasable: true })).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.updateProduct).not.toHaveBeenCalled();
    await expect(service.updateProduct('product-1', { price: 100, isPurchasable: true })).resolves.toMatchObject({ price: 100, isPurchasable: true });
  });

  it('blocks fulfilment transitions while payment is pending', async () => {
    const repository = {
      getOrder: vi.fn().mockResolvedValue({ id: 'order-1', paymentStatus: 'PENDING' }),
      updateOrderStatus: vi.fn(),
    };

    const service = new AdminService(repository as any);

    await expect(service.updateOrderStatus('order-1', { status: 'SHIPPED' })).rejects.toBeInstanceOf(AppError);
    await expect(service.updateOrderStatus('order-1', { status: 'SHIPPED' })).rejects.toMatchObject({ statusCode: 409 });
    expect(repository.updateOrderStatus).not.toHaveBeenCalled();
  });

  it('allows fulfilment transitions once the order is paid', async () => {
    const paidOrder = {
      id: 'order-1',
      orderNumber: 'BBT-TEST',
      status: 'SHIPPED',
      paymentStatus: 'PAID',
      createdAt: new Date(),
      paidAt: new Date(),
      total: 100,
      shippingName: 'Demo',
      shippingPhone: '555',
      shippingCity: 'Istanbul',
      shippingDistrict: 'Kadikoy',
      shippingAddressLine: 'Adres',
      notes: null,
      items: [],
    };
    const repository = {
      getOrder: vi.fn().mockResolvedValue({ id: 'order-1', paymentStatus: 'PAID' }),
      updateOrderStatus: vi.fn().mockResolvedValue(paidOrder),
    };

    const service = new AdminService(repository as any);

    const result = await service.updateOrderStatus('order-1', { status: 'SHIPPED' });
    expect(repository.updateOrderStatus).toHaveBeenCalledWith('order-1', 'SHIPPED');
    expect(result.status).toBe('shipped');
  });

  it('rejects products that only contain video media', async () => {
    const repository = {
      createProduct: vi.fn(),
    };

    const service = new AdminService(repository as any);

    await expect(
      service.createProduct({
        name: 'Demo Product',
        slug: 'demo-product',
        categoryId: 'category-1',
        shortDescription: 'Kisa aciklama',
        description: 'Bu daha detayli bir aciklamadir.',
        sku: 'SKU-001',
        price: 100,
        stock: 1,
        isPublished: true,
        isPurchasable: true,
        images: [
          {
            url: 'https://example.com/video.mp4',
            alt: 'Demo video',
            isPrimary: false,
            kind: 'video',
            thumbnailUrl: 'https://example.com/poster.jpg',
          },
        ],
        specs: [{ name: 'Sensor', value: '1 inch' }],
      }),
    ).rejects.toThrow();
  });

  it('rejects video media without a poster thumbnail', async () => {
    const repository = {
      createProduct: vi.fn(),
    };

    const service = new AdminService(repository as any);

    await expect(
      service.createProduct({
        name: 'Demo Product',
        slug: 'demo-product',
        categoryId: 'category-1',
        shortDescription: 'Kisa aciklama',
        description: 'Bu daha detayli bir aciklamadir.',
        sku: 'SKU-001',
        price: 100,
        stock: 1,
        isPublished: true,
        isPurchasable: true,
        images: [
          {
            url: 'https://example.com/image.jpg',
            alt: 'Demo image',
            isPrimary: true,
            kind: 'image',
          },
          {
            url: 'https://example.com/video.mp4',
            alt: 'Demo video',
            isPrimary: false,
            kind: 'video',
          },
        ],
        specs: [{ name: 'Sensor', value: '1 inch' }],
      }),
    ).rejects.toThrow();
  });

  it('updates images and specs together using nested writes', async () => {
    const product = {
      id: 'product-1',
      name: 'Demo Product',
      slug: 'demo-product',
      brand: 'DJI',
      categoryId: 'category-1',
      category: { id: 'category-1', name: 'Drone', slug: 'drone', description: 'Drone' },
      shortDescription: 'Kisa aciklama',
      description: 'Bu daha detayli bir aciklamadir.',
      sku: 'SKU-001',
      price: 100,
      discountPercent: 0,
      stock: 1,
      isPublished: true,
      isPurchasable: true,
      isBestseller: false,
      images: [{ id: 'image-1', url: 'https://example.com/image.jpg', alt: 'Demo image', isPrimary: true, kind: 'image' }],
      specs: [{ id: 'spec-1', name: 'Sensor', value: '1 inch' }],
    };
    const repository = {
      getProduct: vi.fn().mockResolvedValue(product),
      updateProduct: vi.fn().mockResolvedValue(product),
    };

    const service = new AdminService(repository as any);

    await service.updateProduct('product-1', {
      name: product.name,
      slug: product.slug,
      brand: product.brand,
      categoryId: product.categoryId,
      shortDescription: product.shortDescription,
      description: product.description,
      sku: product.sku,
      price: product.price,
      stock: product.stock,
      isPublished: product.isPublished,
      isPurchasable: product.isPurchasable,
      images: [{ url: 'https://example.com/image.jpg', alt: 'Demo image', isPrimary: true, kind: 'image' }],
      specs: [{ name: 'Sensor', value: '1 inch' }],
    });

    expect(repository.updateProduct).toHaveBeenCalledWith(
      'product-1',
      expect.objectContaining({
        images: expect.objectContaining({ deleteMany: {}, create: expect.any(Array) }),
        specs: expect.objectContaining({ deleteMany: {}, create: expect.any(Array) }),
      }),
    );
  });

  it('rejects duplicate category slugs with 409', async () => {
    const repository = {
      findCategoryBySlug: vi.fn().mockResolvedValue({ id: 'category-1' }),
      createCategory: vi.fn(),
    };
    const service = new AdminService(repository as any);

    await expect(service.createCategory({ name: 'Aksesuar', slug: 'aksesuar' })).rejects.toMatchObject({ statusCode: 409 });
    expect(repository.createCategory).not.toHaveBeenCalled();
  });

  it('refuses to delete a category that still has products', async () => {
    const repository = {
      countCategoryProducts: vi.fn().mockResolvedValue(3),
      deleteCategory: vi.fn(),
    };
    const service = new AdminService(repository as any);

    await expect(service.deleteCategory('category-1')).rejects.toMatchObject({ statusCode: 409 });
    expect(repository.deleteCategory).not.toHaveBeenCalled();
  });

  it('renames a brand across all of its products', async () => {
    const repository = {
      listBrandSummaries: vi.fn(),
      findBrandByName: vi.fn(),
      createBrand: vi.fn(),
      renameBrand: vi.fn().mockResolvedValue({ count: 4 }),
    };
    const service = new AdminService(repository as any);

    const result = await service.renameBrand({ from: 'GoPro', to: 'DJI' });

    expect(result.updated).toBe(4);
    expect(repository.renameBrand).toHaveBeenCalledWith('GoPro', 'DJI');
  });

  it('creates an empty brand for product form suggestions', async () => {
    const repository = {
      findBrandByName: vi.fn().mockResolvedValue(null),
      createBrand: vi.fn().mockResolvedValue({ name: 'Insta360' }),
    };
    const service = new AdminService(repository as any);

    const result = await service.createBrand({ name: 'Insta360' });

    expect(repository.createBrand).toHaveBeenCalledWith('Insta360');
    expect(result).toEqual({ brand: 'Insta360', productCount: 0 });
  });

  it('does not delete a brand that still has products', async () => {
    const repository = {
      countBrandProducts: vi.fn().mockResolvedValue(2),
      deleteBrand: vi.fn(),
    };
    const service = new AdminService(repository as any);

    await expect(service.deleteBrand('DJI')).rejects.toMatchObject({ statusCode: 409 });
    expect(repository.deleteBrand).not.toHaveBeenCalled();
  });
});

describe('AdminService refund email', () => {
  const refund = { id: 'refund-1', status: 'PENDING', amount: 25 };
  const order = {
    id: 'order-1',
    orderNumber: 'BBT-TEST',
    status: 'DELIVERED',
    paymentStatus: 'PAID',
    paymentRef: 'paytr-order-1',
    customerEmail: 'musteri@example.com',
    shippingName: 'Ada & Deniz',
    createdAt: new Date('2026-08-29T10:00:00.000Z'),
    total: 100,
    items: [],
    refunds: [],
  };

  function createRepository(customerRequest = false) {
    return {
      getOrder: vi.fn().mockResolvedValue({ ...order, refunds: customerRequest ? [refund] : [] }),
      createRefund: vi.fn().mockResolvedValue(refund),
      completeRefund: vi.fn().mockResolvedValue({
        ...order, paymentStatus: 'PARTIALLY_REFUNDED', refundedAmount: 25,
      }),
      markRefundFailed: vi.fn(),
      recordRefundFailure: vi.fn(),
    };
  }

  beforeEach(() => {
    vi.mocked(requestRefund).mockReset().mockResolvedValue({ referenceNo: 'paytr-refund-1' });
    vi.mocked(sendMail).mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['manual', 'customer'])('emails a completed %s refund after persistence', async (source) => {
    const repository = createRepository(source === 'customer');
    const payload = source === 'customer' ? { refundId: refund.id } : { manualAmount: 25 };

    await new AdminService(repository as any).refundOrder(order.id, 'admin-1', payload);

    expect(requestRefund).toHaveBeenCalledWith({ merchantOid: order.paymentRef, amount: 25 });
    expect(repository.completeRefund).toHaveBeenCalledBefore(vi.mocked(sendMail));
    expect(sendMail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      to: order.customerEmail,
      subject: 'Para iadeniz tamamlandı — BBT-TEST',
      text: expect.stringContaining('₺25,00'),
      html: expect.stringContaining('Ada &amp; Deniz'),
    }));
  });

  it('does not email the customer when PayTR rejects the refund', async () => {
    const repository = createRepository();
    vi.mocked(requestRefund).mockRejectedValueOnce(new Error('PayTR rejected refund'));

    await expect(new AdminService(repository as any).refundOrder(order.id, 'admin-1', { manualAmount: 25 }))
      .rejects.toThrow('PayTR rejected refund');
    expect(repository.completeRefund).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('keeps a completed refund successful when SMTP fails', async () => {
    const repository = createRepository();
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(sendMail).mockRejectedValueOnce(new Error('SMTP unavailable'));

    await expect(new AdminService(repository as any).refundOrder(order.id, 'admin-1', { manualAmount: 25 }))
      .resolves.toMatchObject({ paymentStatus: 'partially_refunded', refundedAmount: 25 });
    expect(repository.markRefundFailed).not.toHaveBeenCalled();
    expect(repository.recordRefundFailure).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith('[REFUND] Customer email failed', expect.objectContaining({ orderId: order.id, event: 'completed' }));
  });
});
