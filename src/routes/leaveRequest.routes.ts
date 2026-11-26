import { Router } from 'express';
import { LeaveRequestController } from '../controllers/leaveRequest.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import {
  createLeaveRequestSchema,
  reviewLeaveRequestSchema,
} from '../validations/leaveRequest.validation.js';

const router = Router();

router.use(authenticate);

// 1. Học sinh (hoặc Admin xem thử) lấy danh sách đơn đã gửi & gợi ý buổi học
router.get(
  '/my',
  authorize(APP_ROLES.USER, APP_ROLES.ADMIN),
  LeaveRequestController.getMyLeaveRequests
);

// 2. Học sinh gửi đơn xin nghỉ mới
router.post(
  '/',
  authorize(APP_ROLES.USER, APP_ROLES.ADMIN),
  validateRequest(createLeaveRequestSchema),
  LeaveRequestController.createLeaveRequest
);

// 3. Học sinh rút lại đơn khi đang Chờ duyệt
router.delete(
  '/:id/cancel',
  authorize(APP_ROLES.USER, APP_ROLES.ADMIN),
  LeaveRequestController.cancelMyLeaveRequest
);

// 4. Giáo viên (Admin) xem toàn bộ đơn, duyệt / từ chối hoặc xóa đơn
router.get(
  '/',
  authorize(APP_ROLES.ADMIN),
  LeaveRequestController.getAdminLeaveRequests
);

router.patch(
  '/:id/review',
  authorize(APP_ROLES.ADMIN),
  validateRequest(reviewLeaveRequestSchema),
  LeaveRequestController.reviewLeaveRequest
);

router.delete(
  '/:id',
  authorize(APP_ROLES.ADMIN),
  LeaveRequestController.deleteLeaveRequest
);

export const leaveRequestRoutes = router;
