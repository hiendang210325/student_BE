import { Router } from 'express';
import { ClassController } from '../controllers/class.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import {
  createClassSchema,
  updateClassSchema,
  addStudentsToClassSchema,
  saveAttendanceSchema,
  toggleStudentAttendanceSchema,
} from '../validations/class.validation.js';

const router = Router();

// Bảo vệ các API lớp học bằng Authentication Middleware
router.use(authenticate);

// Cả Giáo viên ('admin') và Học sinh ('user') xem được danh sách lớp & điểm danh cá nhân; chi tiết danh sách học sinh trong lớp chỉ dành cho Giáo viên ('admin')
router.get('/', authorize(APP_ROLES.ADMIN, APP_ROLES.USER), ClassController.getClasses);
router.get(
  '/my-attendance',
  authorize(APP_ROLES.ADMIN, APP_ROLES.USER),
  ClassController.getMyAttendance
);
router.get('/:id', authorize(APP_ROLES.ADMIN), ClassController.getClassById);

// Chỉ Giáo viên ('admin') mới được tạo mới, cập nhật, xóa lớp học và quản lý học sinh / điểm danh
router.post(
  '/',
  authorize(APP_ROLES.ADMIN),
  validateRequest(createClassSchema),
  ClassController.createClass
);
router.put(
  '/:id',
  authorize(APP_ROLES.ADMIN),
  validateRequest(updateClassSchema),
  ClassController.updateClass
);
router.delete('/:id', authorize(APP_ROLES.ADMIN), ClassController.deleteClass);

// Quản lý học sinh trong lớp
router.post(
  '/:id/students',
  authorize(APP_ROLES.ADMIN),
  validateRequest(addStudentsToClassSchema),
  ClassController.addStudentsToClass
);
router.delete(
  '/:id/students/:studentId',
  authorize(APP_ROLES.ADMIN),
  ClassController.removeStudentFromClass
);

// Điểm danh theo ngày của lớp học
router.get('/:id/attendance', authorize(APP_ROLES.ADMIN), ClassController.getAttendance);
router.put(
  '/:id/attendance',
  authorize(APP_ROLES.ADMIN),
  validateRequest(saveAttendanceSchema),
  ClassController.saveAttendance
);
router.patch(
  '/:id/attendance/student',
  authorize(APP_ROLES.ADMIN),
  validateRequest(toggleStudentAttendanceSchema),
  ClassController.toggleSingleStudentAttendance
);

export const classRoutes = router;
