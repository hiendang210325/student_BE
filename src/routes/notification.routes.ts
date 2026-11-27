import { Router } from 'express';
import { NotificationController } from '../controllers/notification.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import {
  createManualNotificationSchema,
  toggleStudentReadSchema,
  triggerReminderSchema,
  updateReminderSettingsSchema,
} from '../validations/notification.validation.js';

const router = Router();

router.use(authenticate);

// 1. Học sinh xem và đánh dấu đọc thông báo
router.get(
  '/my',
  authorize(APP_ROLES.USER, APP_ROLES.ADMIN),
  NotificationController.getMyNotifications
);

router.patch(
  '/read-all',
  authorize(APP_ROLES.USER, APP_ROLES.ADMIN),
  NotificationController.markAllRead
);

router.patch(
  '/:id/read',
  authorize(APP_ROLES.USER, APP_ROLES.ADMIN),
  validateRequest(toggleStudentReadSchema),
  NotificationController.toggleReadState
);

// 2. Admin cấu hình Nhắc tự động & phát nhắc ngay
router.put(
  '/settings',
  authorize(APP_ROLES.ADMIN),
  validateRequest(updateReminderSettingsSchema),
  NotificationController.updateSettings
);

router.post(
  '/trigger-reminder',
  authorize(APP_ROLES.ADMIN),
  validateRequest(triggerReminderSchema),
  NotificationController.triggerReminderNow
);

// 3. Admin quản lý lịch sử thông báo & soạn thông báo mới
router.get(
  '/',
  authorize(APP_ROLES.ADMIN),
  NotificationController.getAdminNotifications
);

router.get(
  '/:id',
  authorize(APP_ROLES.ADMIN),
  NotificationController.getAdminNotificationDetail
);

router.post(
  '/',
  authorize(APP_ROLES.ADMIN),
  validateRequest(createManualNotificationSchema),
  NotificationController.createManualNotification
);

router.delete(
  '/:id',
  authorize(APP_ROLES.ADMIN),
  NotificationController.deleteNotification
);

export const notificationRoutes = router;
