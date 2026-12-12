import { env } from '../../config/env.js';
import { decryptBillingIdentity } from '../crypto.js';
import { refundUpdateEmail, type RefundEmailEvent } from './templates.js';
import { isMailConfigured, sendMail } from './transport.js';

interface RefundNotificationOrder {
  id: string;
  orderNumber: string;
  shippingName: string;
  customerEmail?: string | null;
  trackingTokenEncrypted?: string | null;
  userId?: string | null;
}

export async function sendRefundNotification(order: RefundNotificationOrder, event: RefundEmailEvent) {
  if (!order.customerEmail) return;

  const context = { orderId: order.id, event: event.type };
  try {
    if (!isMailConfigured()) {
      console.warn('[REFUND] SMTP not configured; refund email skipped', context);
      return;
    }

    let trackingUrl = order.userId ? `${env.WEB_URL}/siparislerim/${order.id}` : undefined;
    if (order.trackingTokenEncrypted) {
      try {
        const token = decryptBillingIdentity(order.trackingTokenEncrypted);
        trackingUrl = `${env.WEB_URL}/siparis-takip/${encodeURIComponent(token)}`;
      } catch {
        console.warn('[REFUND] Could not read order tracking token', context);
      }
    }

    const email = refundUpdateEmail({ name: order.shippingName, orderNumber: order.orderNumber, trackingUrl }, event);
    await sendMail({ to: order.customerEmail, ...email });
  } catch (error) {
    console.error('[REFUND] Customer email failed', { ...context, error });
  }
}
