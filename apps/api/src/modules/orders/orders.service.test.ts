import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError } from '../../lib/app-error.js';
import { sendMail } from '../../lib/mail/transport.js';
import { OrdersService } from './orders.service.js';

vi.mock('../../lib/mail/transport.js', () => ({
  isMailConfigured: vi.fn(() => true),
  sendMail: vi.fn(async () => undefined),
}));

vi.mock('../../lib/crypto.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/crypto.js')>(),
  decryptBillingIdentity: vi.fn(() => 'guest-tracking-token'),
}));

const paidOrder = {
  id: 'order-1',
  orderNumber: 'BBT-TEST',
  status: 'PENDING',
  paymentStatus: 'PAID',
  createdAt: new Date('2026-08-29T10:00:00.000Z'),
  paidAt: new Date('2026-08-29T10:01:00.000Z'),
  total: 2999,
  customerEmail: 'musteri@example.com',
  refundedAmount: 0,
  shippingName: 'Musteri Test',
  shippingPhone: '05551234567',
  shippingCity: 'Istanbul',
  shippingDistrict: 'Kadikoy',
  shippingAddressLine: 'Moda Caddesi No: 1',
  billingType: 'individual',
  billingName: 'Musteri Test',
  billingPhone: '05551234567',
  billingCity: 'Istanbul',
  billingDistrict: 'Kadikoy',
  billingAddressLine: 'Moda Caddesi No: 1',
  companyName: null,
  taxOffice: null,
  taxNumber: null,
  identityNumberLast4: '1234',
  invoicePdfUrl: null,
  invoiceFileName: null,
  invoiceUploadedAt: null,
  invoiceSentAt: null,
  paymentRef: 'BBTTESTOID',
  notes: null,
  items: [],
  refunds: [],
};

describe('OrdersService', () => {
  beforeEach(() => {
    vi.mocked(sendMail).mockClear();
  });

  it('lists serialized orders for the user', async () => {
    const repository = {
      listOrdersForUser: vi.fn().mockResolvedValue([paidOrder]),
      findOrderForUser: vi.fn(),
    };

    const service = new OrdersService(repository as any);
    const orders = await service.listOrdersForUser('user-1');

    expect(repository.listOrdersForUser).toHaveBeenCalledWith('user-1');
    expect(orders).toHaveLength(1);
    expect(orders[0]?.orderNumber).toBe('BBT-TEST');
    expect(orders[0]?.paymentStatus).toBe('paid');
  });

  it('returns not found for a missing order detail', async () => {
    const repository = {
      listOrdersForUser: vi.fn(),
      findOrderForUser: vi.fn().mockResolvedValue(null),
    };

    const service = new OrdersService(repository as any);

    await expect(service.getOrderForUser('user-1', 'missing-order')).rejects.toBeInstanceOf(AppError);
  });

  it.each(['account', 'guest'])('creates and emails an item-level refund request for a %s order', async (channel) => {
    const order = {
      ...paidOrder,
      userId: channel === 'account' ? 'user-1' : null,
      trackingTokenEncrypted: channel === 'guest' ? 'encrypted-token' : null,
      items: [
        {
          id: 'item-1',
          productId: 'product-1',
          productName: 'Test Drone',
          quantity: 2,
          unitPrice: 1000,
          lineTotal: 2000,
        },
      ],
    };
    const updatedOrder = {
      ...order,
      refunds: [
        {
          id: 'refund-1',
          amount: 1000,
          status: 'PENDING',
          source: 'customer',
          requestedByUserId: 'user-1',
          requestedByEmail: 'musteri@example.com',
          customerReason: 'Yanlis urun',
          customerNote: 'Bir adetini iade etmek istiyorum.',
          requestedAt: new Date('2026-08-29T10:10:00.000Z'),
          restock: false,
          paytrReference: null,
          failureReason: null,
          createdAt: new Date('2026-08-29T10:10:00.000Z'),
          completedAt: null,
          items: [
            {
              id: 'refund-item-1',
              orderItemId: 'item-1',
              productId: 'product-1',
              quantity: 1,
              unitPrice: 1000,
              lineTotal: 1000,
            },
          ],
        },
      ],
    };
    const repository = {
      listOrdersForUser: vi.fn(),
      findOrderForUser: vi.fn().mockResolvedValue(order),
      findOrderByTrackingToken: vi.fn().mockResolvedValue(order),
      createRefundRequest: vi.fn().mockResolvedValue(updatedOrder),
    };

    const service = new OrdersService(repository as any);
    const payload = {
      items: [{ orderItemId: 'item-1', quantity: 1 }],
      reason: 'Yanlis urun',
      note: 'Bir adetini iade etmek istiyorum.',
    };
    const response = channel === 'account'
      ? await service.createRefundRequestForUser('user-1', 'order-1', payload)
      : await service.createRefundRequestByTrackingToken('guest-tracking-token', payload);

    expect(repository.createRefundRequest).toHaveBeenCalledWith('order-1', expect.objectContaining({
      amount: 1000,
      requestedByUserId: channel === 'account' ? 'user-1' : undefined,
      items: [expect.objectContaining({ orderItemId: 'item-1', quantity: 1, lineTotal: 1000 })],
    }));
    expect(sendMail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      to: 'musteri@example.com',
      subject: 'İade talebiniz alındı — BBT-TEST',
      text: expect.stringContaining(channel === 'account' ? '/siparislerim/order-1' : '/siparis-takip/guest-tracking-token'),
    }));
    expect(repository.createRefundRequest).toHaveBeenCalledBefore(vi.mocked(sendMail));
    expect(response.items[0]?.pendingRefundQuantity).toBe(1);
    expect(response.items[0]?.refundableQuantity).toBe(1);
  });

  it('rejects refund requests above the remaining refundable item quantity', async () => {
    const repository = {
      listOrdersForUser: vi.fn(),
      findOrderForUser: vi.fn().mockResolvedValue({
        ...paidOrder,
        items: [
          {
            id: 'item-1',
            productId: 'product-1',
            productName: 'Test Drone',
            quantity: 2,
            unitPrice: 1000,
            lineTotal: 2000,
          },
        ],
        refunds: [
          {
            id: 'refund-1',
            amount: 1000,
            status: 'PENDING',
            items: [{ orderItemId: 'item-1', quantity: 1 }],
          },
        ],
      }),
      createRefundRequest: vi.fn(),
    };

    const service = new OrdersService(repository as any);

    await expect(service.createRefundRequestForUser('user-1', 'order-1', {
      items: [{ orderItemId: 'item-1', quantity: 2 }],
      reason: 'Yanlis urun',
      note: 'Iki adet iade etmek istiyorum.',
    })).rejects.toBeInstanceOf(AppError);
    expect(repository.createRefundRequest).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });
});
