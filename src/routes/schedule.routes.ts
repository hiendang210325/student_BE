import { Router } from 'express';
import { ScheduleController } from '../controllers/schedule.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import {
  createScheduleSchema,
  updateScheduleSchema,
  toggleCancelDateSchema,
} from '../validations/schedule.validation.js';

const router = Router();

router.use(authenticate);

// Cả Giáo viên ('admin') và Học sinh ('user') đều có thể xem lịch học
router.get('/', authorize(APP_ROLES.ADMIN, APP_ROLES.USER), ScheduleController.getSchedules);

// Chỉ Giáo viên ('admin') mới được thêm, sửa, xóa lịch hoặc báo nghỉ buổi lẻ
router.post(
  '/',
  authorize(APP_ROLES.ADMIN),
  validateRequest(createScheduleSchema),
  ScheduleController.createSchedule
);

router.put(
  '/:id',
  authorize(APP_ROLES.ADMIN),
  validateRequest(updateScheduleSchema),
  ScheduleController.updateSchedule
);

router.delete('/:id', authorize(APP_ROLES.ADMIN), ScheduleController.deleteSchedule);

router.patch(
  '/:id/cancel-date',
  authorize(APP_ROLES.ADMIN),
  validateRequest(toggleCancelDateSchema),
  ScheduleController.toggleCancelDate
);

export const scheduleRoutes = router;
