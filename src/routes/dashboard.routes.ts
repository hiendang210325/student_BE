import { Router } from 'express';
import { DashboardController } from '../controllers/dashboard.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { APP_ROLES } from '../config/constants.js';

const router = Router();

router.use(authenticate);

// Huy hiệu đếm số lượng nhẹ trên Sidebar (cho cả Admin & Học sinh)
router.get(
  '/badges',
  authorize(APP_ROLES.ADMIN, APP_ROLES.USER),
  DashboardController.getSidebarBadges
);

// Tổng quan dành cho Giáo viên (Admin)
router.get('/admin', authorize(APP_ROLES.ADMIN), DashboardController.getAdminOverview);

// Tổng quan cá nhân dành cho Học sinh (cho phép cả Admin xem thử chế độ học sinh nếu có)
router.get(
  '/student',
  authorize(APP_ROLES.ADMIN, APP_ROLES.USER),
  DashboardController.getStudentOverview
);

export const dashboardRoutes = router;
