import { Router } from 'express';
import { StudentController } from '../controllers/student.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import {
  createStudentSchema,
  updateStudentSchema,
  studentQuerySchema,
} from '../validations/student.validation.js';

const router = Router();

// Bảo vệ toàn bộ các API học sinh bằng Authentication Middleware
router.use(authenticate);

// Lấy dữ liệu thống kê tổng quan số lượng học sinh (Chỉ Admin/Giáo viên)
router.get('/stats', authorize(APP_ROLES.ADMIN), StudentController.getStats);

// Lấy danh sách học sinh (Chỉ Admin/Giáo viên)
router.get(
  '/',
  authorize(APP_ROLES.ADMIN),
  validateRequest(studentQuerySchema),
  StudentController.getStudents
);

// Lấy toàn bộ lịch sử điểm danh của một học sinh theo ID hoặc mã học sinh
router.get(
  '/:id/attendance',
  authorize(APP_ROLES.ADMIN, APP_ROLES.USER),
  StudentController.getStudentAttendance
);

// Lấy chi tiết thông tin một học sinh theo mã ID hoặc mã học sinh (Cho phép cả Admin và Học sinh)
router.get(
  '/:id',
  authorize(APP_ROLES.ADMIN, APP_ROLES.USER),
  StudentController.getStudentById
);

// Thêm mới một học sinh vào hệ thống (Chỉ Admin/Giáo viên)
router.post(
  '/',
  authorize(APP_ROLES.ADMIN),
  validateRequest(createStudentSchema),
  StudentController.createStudent
);

// Cập nhật thông tin chi tiết của học sinh (Chỉ Admin/Giáo viên)
router.put(
  '/:id',
  authorize(APP_ROLES.ADMIN),
  validateRequest(updateStudentSchema),
  StudentController.updateStudent
);

// Xóa mềm: Chuyển học sinh vào "Thùng rác" (Chỉ Admin/Giáo viên)
router.delete('/:id', authorize(APP_ROLES.ADMIN), StudentController.softDeleteStudent);

// Khôi phục học sinh từ "Thùng rác" trở lại danh sách lớp học (Chỉ Admin/Giáo viên)
router.post(
  '/:id/restore',
  authorize(APP_ROLES.ADMIN),
  StudentController.restoreStudent
);

// Xóa vĩnh viễn học sinh khỏi cơ sở dữ liệu (Chỉ Admin/Giáo viên)
router.delete(
  '/:id/permanent',
  authorize(APP_ROLES.ADMIN),
  StudentController.permanentDeleteStudent
);

export const studentRoutes = router;
