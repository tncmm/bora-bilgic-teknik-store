import { Router } from 'express';

import { requireAuth } from '../../middleware/auth.js';
import { refundRequestLimiter } from '../../middleware/rate-limit.js';
import { OrdersController } from './orders.controller.js';

const router = Router();
const controller = new OrdersController();

router.get('/track/:token', controller.trackOrder);
// Public uctur: takip token'i 24 byte rastgele olsa da sızan bir token ile
// sınırsız iade talebi satırı üretilememesi icin limiter baglanir.
router.post('/track/:token/refund-requests', refundRequestLimiter, controller.createTrackedRefundRequest);

router.use(requireAuth);
router.get('/me', controller.listMyOrders);
router.get('/me/:orderId', controller.getMyOrder);
router.post('/me/:orderId/refund-requests', controller.createMyRefundRequest);

export { router as ordersRoutes };
