import { Router } from 'express';
import { ClassController } from '../controllers/class.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { APP_ROLES } from '../config/constants.js';

const router = Router();

// Bảo vệ các API lớp học bằng Authentication Middleware
router.use(authenticate);

// Cả Giáo viên ('admin') và Học sinh ('user') đều có thể xem danh sách & chi tiết lớp học
router.get('/', authorize(APP_ROLES.ADMIN, APP_ROLES.USER), ClassController.getClasses);
router.get('/:id', authorize(APP_ROLES.ADMIN, APP_ROLES.USER), ClassController.getClassById);

// Chỉ Giáo viên ('admin') mới được tạo mới, cập nhật hoặc xóa lớp học
router.post('/', authorize(APP_ROLES.ADMIN), ClassController.createClass);
router.put('/:id', authorize(APP_ROLES.ADMIN), ClassController.updateClass);
router.delete('/:id', authorize(APP_ROLES.ADMIN), ClassController.deleteClass);

export const classRoutes = router;
